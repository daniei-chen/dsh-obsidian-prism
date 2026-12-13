// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EFFORT_MEMORY_KEY, EFFORT_SLIDER_SETTINGS_EVENT, EFFORT_SLIDER_SETTINGS_KEY, LEGACY_EFFORT_SLIDER_SETTINGS_KEY,
  EffortSliderController, getRememberedModelEffort, loadEffortMemory, readEffortSliderSettings,
  rememberModelEffort, writeEffortSliderSettings, knobOffsetOf, type EffortSliderConfig, type ModelBridgeSnapshot,
} from '../src/theme/client/runtime/effort-slider.ts'
import { EffortMenuBridge } from '../src/theme/client/runtime/effort-menu-bridge.ts'
import type { PrismDomReceiver, PrismDomSubscribe } from '../src/theme/client/runtime/dom-observation.ts'

const config: EffortSliderConfig = {
  enabled: true, effortSliderModule: 'on', effortSliderMaterial: 'starfield', effortMemory: 'on', localeCode: 'en',
  isDark: true, accentTone: 'follow', palette: 'obsidian', ambientIntensity: 1, reduceMotion: true,
}
const levels = ['off', 'low', 'medium', 'high', 'max']
const controllers: Array<{ destroy: () => void }> = []
let now = 0

function snapshot(model = 'a', effort: string | undefined = 'low', extra: Partial<ModelBridgeSnapshot> = {}): ModelBridgeSnapshot {
  return {
    current: { provider: 'native', model, ...(effort === undefined ? {} : { reasoningEffort: effort }) },
    effectiveEffort: effort, locked: false, open: true, pane: 'effort',
    groups: [{ id: 'native', name: 'Native', models: ['a', 'b', 'c'].map(id => ({
      id, name: id, reasoning: { defaultEffort: 'low', efforts: levels.map(id => ({ id, name: id })) },
    })) }], ...extra,
  }
}

function emit(state: ModelBridgeSnapshot): void {
  document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: state }))
}

function mount(overrides: Partial<EffortSliderConfig> = {}, state = snapshot()) {
  document.body.innerHTML = '<div data-model-selector-root></div><div data-model-selector-panel><div data-model-native-effort><button>Native effort</button></div></div>'
  const root = document.querySelector<HTMLElement>('[data-model-selector-root]')!
  const select = vi.fn()
  root.addEventListener('dsh:prism:select-model', select)
  const controller = new EffortSliderController(document, localStorage)
  controllers.push(controller)
  controller.configure({ ...config, ...overrides })
  controller.attach()
  emit(state)
  const track = () => document.querySelector<HTMLElement>('.ces-track')!
  return { controller, root, select, track }
}

function pointer(track: HTMLElement, type: string, fraction: number, pointerId = 1): Event {
  now += 16
  const event = new MouseEvent(type, { button: 0, clientX: 14 + 192 * fraction, clientY: 14, bubbles: true, cancelable: true })
  Object.defineProperty(event, 'pointerId', { value: pointerId })
  track.dispatchEvent(event)
  return event
}

beforeEach(() => {
  now = 0
  localStorage.clear()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 220, height: 28, right: 220, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
  })
})
afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy()
  document.body.replaceChildren()
  document.head.querySelector('#ag-codex-effort-slider-styles')?.remove()
  delete (window as unknown as Record<string, unknown>).__agCodexEffortSliderInstance
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('effort settings migration and runtime ownership', () => {
  it('reads legacy reducedMotion and ticks without writing, then saves an explicit current-format edit', () => {
    localStorage.setItem(LEGACY_EFFORT_SLIDER_SETTINGS_KEY, JSON.stringify({ reducedMotion: true, ticks: 'dim' }))
    expect(readEffortSliderSettings()).toEqual({ v: 1, motion: 'quick', ticks: 'dim' })
    expect(localStorage.getItem(EFFORT_SLIDER_SETTINGS_KEY)).toBeNull()
    expect(writeEffortSliderSettings({ motion: 'full' })).toEqual({ v: 1, motion: 'full', ticks: 'dim' })
    expect(JSON.parse(localStorage.getItem(EFFORT_SLIDER_SETTINGS_KEY)!)).toEqual({ v: 1, motion: 'full', ticks: 'dim' })
    expect(localStorage.getItem(LEGACY_EFFORT_SLIDER_SETTINGS_KEY)).not.toBeNull()
  })

  it.each(['null', '[]', 'false', '{', '{"motion":"bogus","ticks":"bogus"}'])('normalizes invalid settings %s', raw => {
    localStorage.setItem(EFFORT_SLIDER_SETTINGS_KEY, raw)
    expect(readEffortSliderSettings()).toEqual({ v: 1, motion: 'fast', ticks: 'highlight' })
  })

  it('refreshes settings from current/legacy storage and upstream events, then retires those listeners', () => {
    const { controller, track } = mount()
    const open = () => track().dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }))
    open()
    localStorage.setItem(EFFORT_SLIDER_SETTINGS_KEY, JSON.stringify({ motion: 'quick', ticks: 'hidden' }))
    window.dispatchEvent(new StorageEvent('storage', { key: EFFORT_SLIDER_SETTINGS_KEY, storageArea: localStorage }))
    expect(track().querySelector('.ces-ticks')).toBeNull()
    expect(document.querySelector('[data-ces-setting="quick"]')?.getAttribute('aria-pressed')).toBe('true')
    localStorage.removeItem(EFFORT_SLIDER_SETTINGS_KEY)
    localStorage.setItem(LEGACY_EFFORT_SLIDER_SETTINGS_KEY, JSON.stringify({ motion: 'full', ticks: 'dim' }))
    window.dispatchEvent(new StorageEvent('storage', { key: LEGACY_EFFORT_SLIDER_SETTINGS_KEY, storageArea: localStorage }))
    expect(track().querySelector('.ces-ticks')?.getAttribute('data-ticks-mode')).toBe('dim')
    writeEffortSliderSettings({ ticks: 'highlight' })
    window.dispatchEvent(new CustomEvent(EFFORT_SLIDER_SETTINGS_EVENT))
    expect(track().querySelector('.ces-ticks')?.getAttribute('data-ticks-mode')).toBe('highlight')
    expect(track().closest('[data-ag-prism-root]')?.getAttribute('translate')).toBe('no')
    controller.destroy()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    window.dispatchEvent(new CustomEvent(EFFORT_SLIDER_SETTINGS_EVENT))
    expect(document.querySelector('.ces-ag-section')).toBeNull()
  })

  it('cancels a long press when settings replace the active track', () => {
    vi.useFakeTimers()
    const { track } = mount()
    pointer(track(), 'pointerdown', 0.25)
    writeEffortSliderSettings({ ticks: 'hidden' })
    window.dispatchEvent(new CustomEvent(EFFORT_SLIDER_SETTINGS_EVENT))
    vi.advanceTimersByTime(500)
    expect(document.querySelector('[data-ces-settings]')).toBeNull()
  })

  it('publishes saved edits to a mounted slider without a model-state refresh', () => {
    const { track, select } = mount()
    writeEffortSliderSettings({ ticks: 'hidden' })
    expect(track().querySelector('.ces-ticks')).toBeNull()
    expect(select).not.toHaveBeenCalled()
  })

  it('mounts in the open panel and rejects events immediately when that native panel closes', () => {
    const { controller, track, select } = mount()
    const panel = track().closest<HTMLElement>('[data-model-selector-panel]')!
    const hiddenPanel = panel.cloneNode(false) as HTMLElement
    hiddenPanel.hidden = true
    panel.before(hiddenPanel)
    controller.configure(config)
    expect(track().closest('[data-model-selector-panel]')).toBe(panel)
    panel.setAttribute('data-state', 'closed')
    pointer(track(), 'pointerdown', 1)
    pointer(track(), 'pointerup', 1)
    track().dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(select).not.toHaveBeenCalled()
    controller.configure(config)
    expect(document.querySelector('.ces-track')).toBeNull()
    expect(panel.querySelector<HTMLElement>('[data-model-native-effort]')?.hidden).toBe(false)
  })
})

describe('effort gesture modes and native submission', () => {
  it.each([false, true])('waits for native peak confirmation and retires label effects (reduceMotion=%s)', reduceMotion => {
    const { controller, track } = mount({ reduceMotion, effortMemory: 'off' })
    const label = document.querySelector<HTMLElement>('.ces-ag-effort-value')!
    const cancel = vi.fn()
    const animate = vi.fn(() => ({ cancel }))
    Object.defineProperty(label, 'animate', { value: animate })
    pointer(track(), 'pointerdown', 1)
    expect(animate).toHaveBeenCalledTimes(reduceMotion ? 0 : 1)
    pointer(track(), 'pointerup', 1)
    emit(snapshot('a', 'low', { selecting: true }))
    expect(animate).toHaveBeenCalledTimes(reduceMotion ? 0 : 1)
    emit(snapshot('a', 'max'))
    emit(snapshot('a', 'max'))
    expect(animate).toHaveBeenCalledTimes(reduceMotion ? 0 : 2)
    controller.destroy()
    expect(cancel).toHaveBeenCalledTimes(reduceMotion ? 0 : 2)
  })

  it.each(['fast', 'quick', 'full'] as const)('follows fractional %s positions even when the selected detent is unchanged', motion => {
    writeEffortSliderSettings({ motion, ticks: 'highlight' })
    const { select, track } = mount({ reduceMotion: false, effortMemory: 'off' })
    const active = track()
    pointer(active, 'pointerdown', 0.25)
    pointer(active, 'pointermove', 0.3125)
    expect(active.style.getPropertyValue('--ces-fill')).toBe(knobOffsetOf(0.3125))
    expect(active.getAttribute('aria-valuenow')).toBe('1')
    pointer(active, 'pointermove', 0.4375)
    expect(active.querySelectorAll('.ces-tick.is-on')).toHaveLength(2)
    expect(active.getAttribute('aria-valuenow')).toBe('2')
    emit(snapshot())
    expect(active.style.getPropertyValue('--ces-fill')).toBe(knobOffsetOf(0.4375))
    pointer(active, 'pointermove', 0.5)
    expect(active.querySelectorAll('.ces-tick.is-on')).toHaveLength(3)
    expect(select).not.toHaveBeenCalled()
    pointer(active, 'pointerup', 0.5)
    expect(select).toHaveBeenCalledOnce()
  })

  it.each(['fast', 'quick', 'full'] as const)('previews %s drags and commits once through the native model bridge on release', motion => {
    writeEffortSliderSettings({ motion })
    const { select, track } = mount({ effortMemory: 'off', reduceMotion: false })
    pointer(track(), 'pointerdown', 0.4)
    expect(track().getAttribute('aria-valuenow')).toBe('2')
    pointer(track(), 'pointermove', 0.65)
    pointer(track(), 'pointermove', 0.95)
    expect(select).not.toHaveBeenCalled()
    pointer(track(), 'pointerup', 1)
    expect(select).toHaveBeenCalledOnce()
    expect(select.mock.calls[0]![0].detail).toEqual({ provider: 'native', model: 'a', reasoningEffort: 'max' })
    expect(localStorage.getItem(EFFORT_MEMORY_KEY)).toBeNull()
  })

  it.each([['fast', false, '2'], ['quick', false, '1'], ['full', false, '1'], ['fast', true, '1']] as const)(
    'uses %s movement thresholds with reduced motion %s', (motion, reduceMotion, index) => {
      writeEffortSliderSettings({ motion })
      const { track, select } = mount({ reduceMotion, effortMemory: 'off' })
      pointer(track(), 'pointerdown', 0.25)
      pointer(track(), 'pointermove', 0.35)
      expect(track().getAttribute('aria-valuenow')).toBe(index)
      pointer(track(), 'pointercancel', 0.35)
      expect(select).not.toHaveBeenCalled()
      expect(track().getAttribute('aria-valuenow')).toBe('1')
    })

  it.each([['fast', false, 'low'], ['quick', false, 'low'], ['full', false, 'medium'], ['full', true, 'low']] as const)(
    'uses %s release projection with reduced motion %s', (motion, reduceMotion, effort) => {
      writeEffortSliderSettings({ motion })
      const { track, select } = mount({ reduceMotion, effortMemory: 'off' }, snapshot('a', 'off'))
      pointer(track(), 'pointerdown', 0.1)
      pointer(track(), 'pointermove', 0.2)
      pointer(track(), 'pointerup', 0.3)
      expect(select).toHaveBeenCalledOnce()
      expect(select.mock.calls[0]![0].detail.reasoningEffort).toBe(effort)
    })

  it.each(['pointercancel', 'lostpointercapture', 'blur', 'lock'])(
    'drops the uncommitted draft on %s and releases capture', ending => {
      const { track, select } = mount()
      const active = track()
      const release = vi.fn()
      active.setPointerCapture = vi.fn()
      active.hasPointerCapture = () => true
      active.releasePointerCapture = release
      pointer(active, 'pointerdown', 1)
      if (ending === 'blur') window.dispatchEvent(new Event('blur'))
      else if (ending === 'lock') emit(snapshot('a', 'low', { locked: true }))
      else pointer(active, ending, 1)
      pointer(active, 'pointerup', 1)
      expect(select).not.toHaveBeenCalled()
      expect(release).toHaveBeenCalledWith(1)
      expect(track().getAttribute('aria-valuenow')).toBe('1')
    })

  it('ignores another pointer and uses the final release coordinate without a move event', () => {
    const { select, track } = mount({ effortMemory: 'off' })
    pointer(track(), 'pointerdown', 0.25)
    pointer(track(), 'pointermove', 1, 2)
    pointer(track(), 'pointerup', 1, 2)
    expect(select).not.toHaveBeenCalled()
    expect(track().getAttribute('aria-valuenow')).toBe('1')
    pointer(track(), 'pointerup', 1)
    expect(select.mock.calls[0]![0].detail.reasoningEffort).toBe('max')
  })
})

describe('acknowledged effort memory and coexistence', () => {
  it('saves only acknowledged native effort, including provider-default removal', () => {
    const state = snapshot()
    const groups = state.groups.map(group => ({ ...group, models: group.models.map(model => ({
      ...model, reasoning: { efforts: model.reasoning!.efforts },
    })) }))
    const { track, select } = mount({}, { ...state, groups })
    track().dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(select).toHaveBeenCalledOnce()
    expect(getRememberedModelEffort('native', 'a')).toBe('low')
    emit({ ...snapshot('a', 'low', { selecting: true }), groups })
    expect(getRememberedModelEffort('native', 'a')).toBe('low')
    emit({ ...snapshot('a', 'max'), groups })
    expect(getRememberedModelEffort('native', 'a')).toBe('max')
    track().dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(getRememberedModelEffort('native', 'a')).toBe('max')
    emit({ ...snapshot(), effectiveEffort: undefined, current: { provider: 'native', model: 'a' }, groups })
    expect(getRememberedModelEffort('native', 'a')).toBeUndefined()
  })

  it('keeps restore pending across a locked switch and submits only a supported effort when unlocked', () => {
    rememberModelEffort('native', 'b', 'max')
    const { select } = mount()
    emit(snapshot('b', 'low', { locked: true }))
    expect(select).not.toHaveBeenCalled()
    expect(getRememberedModelEffort('native', 'b')).toBe('max')
    emit(snapshot('b', 'low'))
    expect(select).toHaveBeenCalledOnce()
    expect(select.mock.calls[0]![0].detail).toEqual({ provider: 'native', model: 'b', reasoningEffort: 'max' })
    rememberModelEffort('native', 'c', 'unavailable')
    emit(snapshot('c', 'high'))
    expect(select).toHaveBeenCalledOnce()
    expect(getRememberedModelEffort('native', 'c')).toBe('high')
  })

  it('supports bounded opaque native IDs and retains the most recently updated model', () => {
    for (let index = 0; index < 64; index++) rememberModelEffort('native', String(index), 'BudgetAUTO')
    rememberModelEffort('native', '0', 'CustomTier')
    rememberModelEffort('native', '64', 'high')
    const models = loadEffortMemory().models
    expect(Object.keys(models)).toHaveLength(64)
    expect(models['native/0']).toBe('CustomTier')
    expect(models['native/1']).toBeUndefined()
    localStorage.setItem(EFFORT_MEMORY_KEY, '{"models":{"__proto__":"max","native/a":"BudgetAUTO","":"low","bad":false}}')
    expect(loadEffortMemory().models['__proto__']).toBe('max')
    expect(getRememberedModelEffort('native', 'a')).toBe('BudgetAUTO')
  })

  it('runs memory with the slider off, yields it in auto, and never stops an external owner', () => {
    rememberModelEffort('native', 'b', 'max')
    const { controller, select } = mount({ effortSliderModule: 'off' })
    emit(snapshot('b', 'low'))
    expect(select).toHaveBeenCalledOnce()
    expect(document.querySelector('.ces-track')).toBeNull()
    const stop = vi.fn()
    ;(window as unknown as Record<string, unknown>).__agCodexEffortSliderInstance = { stop }
    const style = document.createElement('style')
    style.id = 'ag-codex-effort-slider-styles'
    document.head.append(style)
    controller.configure({ ...config, effortSliderModule: 'auto' })
    const before = localStorage.getItem(EFFORT_MEMORY_KEY)
    emit(snapshot('a', 'high'))
    expect(localStorage.getItem(EFFORT_MEMORY_KEY)).toBe(before)
    expect(controller.getState()).toMatchObject({ yieldedToExternal: true, mountedPrism: false, memoryGuardActive: false })
    controller.destroy()
    expect(stop).not.toHaveBeenCalled()
    expect(style.isConnected).toBe(true)
  })
})

function mountMenu() {
  document.body.innerHTML = '<div role="menu" aria-label="Reasoning Effort"><button role="menuitemradio" aria-checked="true">Off</button><button role="menuitemradio" aria-disabled="true">Low</button><button role="menuitemradio">High</button><button role="menuitemradio">Max</button></div>'
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!
  let receive: PrismDomReceiver = () => {}
  const update = vi.fn()
  const unsubscribe = vi.fn()
  const observeDom: PrismDomSubscribe = (_interests, callback) => {
    receive = callback
    return { active: true, update, unsubscribe }
  }
  const bridge = new EffortMenuBridge({ doc: document, enabled: true, label: 'Effort', reduceMotion: true, material: 'starfield', observeDom })
  controllers.push(bridge)
  const radios = [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
  const clicks = vi.fn()
  for (const radio of radios) radio.addEventListener('click', () => {
    clicks(radio.textContent)
    for (const entry of radios) entry.setAttribute('aria-checked', String(entry === radio))
  })
  bridge.attach()
  return { bridge, menu, radios, clicks, update, unsubscribe,
    track: menu.querySelector<HTMLElement>('[role="slider"]')!,
    notify: (records: MutationRecord[]) => receive(records),
  }
}

describe('native effort radio adapter boundaries', () => {
  it('coalesces host updates, ignores its own writes and rejects a retired scheduled callback', () => {
    const frames = new Map<number, FrameRequestCallback>()
    let next = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++next, callback); return next })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
    const { bridge, notify, radios, track } = mountMenu()
    const record = { type: 'attributes', target: radios[3], attributeName: 'aria-checked' } as MutationRecord
    radios[0]!.setAttribute('aria-checked', 'false')
    radios[3]!.setAttribute('aria-checked', 'true')
    void notify([record])
    void notify([record])
    expect(frames.size).toBe(1)
    const callback = [...frames.values()][0]!
    frames.clear()
    callback(16)
    expect(track.getAttribute('aria-valuetext')).toBe('Max')
    void notify([{ type: 'attributes', target: track, attributeName: 'aria-valuenow' } as MutationRecord])
    expect(frames.size).toBe(0)
    void notify([record])
    const retired = [...frames.values()][0]!
    bridge.configure({ enabled: false })
    bridge.configure({ enabled: true })
    void notify([record])
    retired(32)
    expect(frames.size).toBe(1)
    bridge.destroy()
    expect(frames.size).toBe(0)
  })

  it('watches host checked/disabled/text attributes and applies live configuration without another mount', () => {
    const { bridge, update, track, menu, radios } = mountMenu()
    expect(update.mock.calls.at(-1)![0]).toEqual(expect.arrayContaining([
      expect.objectContaining({ target: menu, options: expect.objectContaining({ characterData: true,
        attributeFilter: expect.arrayContaining(['aria-checked', 'disabled', 'aria-disabled']) }) }),
    ]))
    radios[0]!.setAttribute('aria-checked', 'false')
    radios[3]!.setAttribute('aria-checked', 'true')
    bridge.configure({ label: '推理强度', material: 'crystal', reduceMotion: false })
    expect(menu.querySelector('[role="slider"]')).toBe(track)
    expect(track.getAttribute('aria-valuetext')).toBe('Max')
    expect(track.getAttribute('aria-label')).toBe('推理强度')
    expect(track.hasAttribute('data-ces-static')).toBe(false)
  })

  it('clicks enabled native radios, skips disabled levels, consumes effort keys and leaves composition untouched', () => {
    const { track, clicks } = mountMenu()
    const nativeKey = vi.fn()
    document.addEventListener('keydown', nativeKey)
    try {
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
      expect(clicks.mock.calls).toEqual([['High']])
      expect(nativeKey).not.toHaveBeenCalled()
      expect(track.getAttribute('aria-valuenow')).toBe('2')
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, isComposing: true }))
      const handled = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })
      handled.preventDefault()
      track.dispatchEvent(handled)
      expect(clicks).toHaveBeenCalledOnce()
    } finally { document.removeEventListener('keydown', nativeKey) }
  })

  it('previews a pointer without changing radios, cancels cleanly and commits only the owned pointer release', () => {
    const { track, clicks, radios } = mountMenu()
    pointer(track, 'pointerdown', 1)
    expect(track.getAttribute('aria-valuetext')).toBe('Max')
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true')
    pointer(track, 'pointercancel', 1)
    expect(track.getAttribute('aria-valuetext')).toBe('Off')
    expect(clicks).not.toHaveBeenCalled()
    pointer(track, 'pointerdown', 2 / 3)
    pointer(track, 'pointerup', 1, 2)
    expect(clicks).not.toHaveBeenCalled()
    pointer(track, 'pointerup', 2 / 3)
    expect(clicks.mock.calls).toEqual([['High']])
  })

  it.each(['disabled', 'removed', 'reused', 'hidden', 'replaced'])(
    'rejects a gesture after the host menu is %s before observation is delivered', ending => {
      const { track, bridge, menu, radios, clicks } = mountMenu()
      pointer(track, 'pointerdown', 1)
      if (ending === 'disabled') bridge.configure({ enabled: false })
      if (ending === 'removed') menu.remove()
      if (ending === 'reused') menu.setAttribute('aria-label', 'Model provider')
      if (ending === 'hidden') menu.hidden = true
      if (ending === 'replaced') radios[3]!.replaceWith(radios[3]!.cloneNode(true))
      pointer(track, 'pointerup', 1)
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
      expect(clicks).not.toHaveBeenCalled()
    })

  it('rejects disabled release targets and drops pointer capture on blur', () => {
    const { track, radios, clicks } = mountMenu()
    pointer(track, 'pointerdown', 1)
    radios[3]!.setAttribute('disabled', '')
    pointer(track, 'pointerup', 1)
    expect(clicks).not.toHaveBeenCalled()
    expect(track.getAttribute('aria-valuetext')).toBe('Off')
    pointer(track, 'pointerdown', 2 / 3)
    window.dispatchEvent(new Event('blur'))
    pointer(track, 'pointerup', 2 / 3)
    expect(clicks).not.toHaveBeenCalled()
  })
})
