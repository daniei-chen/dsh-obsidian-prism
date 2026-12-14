// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import auraModule from '../src/theme/client/runtime/upstream-conv-aura.cjs'
import rimModule from '../src/theme/client/runtime/upstream-prism-rim-canvas.cjs'
import streamModule from '../src/theme/client/runtime/upstream-stream-choreography.cjs'
import { SmoothCaretController } from '../src/theme/client/runtime/smooth-caret.ts'
import { NativePrismLayout } from '../src/native-layout.ts'
import { validateImportedConfigJson } from '../src/theme/shared/schema.ts'

beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})
afterEach(() => {
  document.body.replaceChildren()
  for (const name of ['data-ag-cs-perf-mode', 'data-ag-cs-motion', 'data-ag-prism-native']) document.documentElement.removeAttribute(name)
  Reflect.deleteProperty(document, 'hidden')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function auraFixture(dark = false, spectrum = 'default') {
  const seat = document.createElement('main')
  Object.defineProperties(seat, { clientWidth: { value: 800 }, clientHeight: { value: 900 } })
  seat.innerHTML = '<div data-content-phase="active" data-conversation-session="fixture"></div>'
  document.body.append(seat)
  let motion = true
  const draw = vi.fn()
  const renderer = { mode: '2d', resize: vi.fn(), draw, drawStaticSnapshot: draw,
    dispose: vi.fn(), invalidate: vi.fn(), setPaused: vi.fn() }
  const controller = auraModule.createConvAuraController({
    isDestroyed: () => false, isHomeRippleEnabled: () => true,
    isMotionStandardOrUltra: () => motion, isDarkTheme: () => dark, getSpectrumMode: () => spectrum,
    isWindowFocused: () => true, getAmbientIntensity: () => 0.7,
    conversationViewSelector: '[data-content-phase="active"]',
    getActiveSessionId: () => 'fixture', getSeatParent: () => seat,
    rippleCore: { mountBrandHorizonGlow: () => renderer },
    setAttrIfChanged: (element: Element, name: string, value: string) => element.setAttribute(name, value),
    runGuardedMut: (callback: () => void) => callback(),
  })
  return { controller, draw, setMotion: (value: boolean) => { motion = value } }
}

describe('upstream beta.10 native optics', () => {
  it('ignores nested side questions, subagents and browser panels but reads the active conversation', () => {
    const { controller } = auraFixture()
    const view = document.querySelector('[data-content-phase="active"]')!
    try {
      controller.sync()
      for (const attrs of ['data-testid="side-question-tab-content"', 'data-testid="side-question-tab-conversation"',
        'data-testid="subagent-tab-conversation"', 'data-side-panel-body', 'data-sidebar-root']) {
        view.innerHTML = '<section ' + attrs + '><button data-composer-submit data-composer-stop></button>'
          + '<div data-testid="side-question-panel"></div><div role="alert" data-error="true"></div></section>'
        controller.sync()
        expect(controller.getInstance().phase).toBe('idle')
      }
      view.innerHTML = '<div data-testid="side-question-panel"></div>'
      controller.sync()
      expect(controller.getInstance().phase).toBe('awaiting-decision')
      view.innerHTML = '<div role="alert" data-error="true"></div>'
      controller.sync()
      expect(controller.getInstance().phase).toBe('error-halted')
    } finally { controller.unmount() }
  })

  it.each(['complete', 'decision-clear'])('settles %s immediately at its deadline in performance mode', phase => {
    document.documentElement.setAttribute('data-ag-cs-perf-mode', 'performance')
    const { controller, draw } = auraFixture()
    const view = document.querySelector('[data-content-phase="active"]')!
    try {
      vi.advanceTimersByTime(100)
      controller.sync()
      view.innerHTML = phase === 'complete' ? '<button data-composer-submit data-composer-stop></button>'
        : '<div data-testid="interaction-takeover-card"></div>'
      controller.sync()
      vi.advanceTimersByTime(100)
      view.replaceChildren()
      controller.sync()
      const seat = controller.getInstance()
      expect(seat.phase).toBe(phase)
      vi.advanceTimersByTime(phase === 'complete' ? 1400 : 400)
      controller.sync()
      expect(seat.phase).toBe('idle')
      expect(seat.sleeping).toBe(true)
      draw.mockClear()
      vi.advanceTimersByTime(1200)
      expect(draw).not.toHaveBeenCalled()
    } finally { controller.unmount() }
  })

  it('keeps the native dark lift active past 520ms, releases at 720ms and leaves reduced motion still', () => {
    const html = document.documentElement
    html.setAttribute('data-ag-cs-dark-aura', 'balanced')
    html.setAttribute('data-ag-cs-palette', 'warm')
    const { controller, draw, setMotion } = auraFixture(true)
    try {
      vi.advanceTimersByTime(1_000)
      controller.sync()
      const seat = controller.getInstance()
      const start = performance.now()
      controller.triggerLiftoffEbb(start)
      expect(draw.mock.calls.at(-1)?.[2]).toBeCloseTo(0.09072, 6)
      expect(draw.mock.calls.at(-1)?.[3]).toMatchObject({ prism: 0.02, speed: 0.78, still: false })
      vi.advanceTimersByTime(540)
      controller.wake(true)
      expect(seat.liftoffAt).toBe(start)
      expect(draw.mock.calls.at(-1)?.[3].surge).toBeGreaterThan(0)
      vi.advanceTimersByTime(180)
      controller.wake(true)
      expect(seat.liftoffAt).toBe(0)
      expect(draw.mock.calls.at(-1)?.[3]).toMatchObject({ prism: 0.86, surge: 0 })
      setMotion(false)
      controller.triggerLiftoffEbb(performance.now())
      expect(seat.liftoffAt).toBe(0)
      expect(draw.mock.calls.at(-1)?.[3]).toMatchObject({ prism: 0.86, still: true })
      expect(controller.getInstance()).toBe(seat)
    } finally {
      controller.unmount()
      html.removeAttribute('data-ag-cs-palette')
      html.removeAttribute('data-ag-cs-dark-aura')
    }
  })

  it('recolors a settled conversation frame, including single-color and tint-off transitions, without remounting', () => {
    const { controller, draw, setMotion } = auraFixture()
    const html = document.documentElement
    const publish = () => window.dispatchEvent(new Event('ag-prism-wp-vars-updated'))
    const payload = () => draw.mock.calls.at(-1)?.[3]
    try {
      setMotion(false)
      controller.sync()
      const first = controller.getInstance()
      expect(payload()).toMatchObject({ ambientIntensity: 0.7, wpPalette: null, conv: true })
      html.setAttribute('data-ag-wp-live', 'light')
      html.style.setProperty('--ag-wp-glow-0', '#12c')
      html.style.setProperty('--ag-wp-prism-1-rgb', '21,40,80')
      publish()
      expect(payload().ambientIntensity).toBeCloseTo(0.7 * 0.85)
      expect(payload().wpPalette.colors).toEqual(['#12c', '21,40,80'])
      const before = draw.mock.calls.length
      publish()
      expect(draw).toHaveBeenCalledTimes(before)
      html.style.setProperty('--ag-wp-glow-0', '#dec')
      publish()
      expect(draw).toHaveBeenCalledTimes(before + 1)
      expect(payload().wpPalette.colors[0]).toBe('#dec')
      html.setAttribute('data-ag-wp-persona', 'achromatic-silver')
      publish()
      expect(payload().wpPalette.colors).toHaveLength(2)
      expect(payload().ambientIntensity).toBeCloseTo(0.7 * 0.72)
      html.setAttribute('data-ag-wp-persona', 'mono')
      publish()
      expect(payload()).toMatchObject({ spectrum: 'mono', wpPalette: { mono: 1 } })
      html.removeAttribute('data-ag-wp-live')
      publish()
      expect(payload()).toMatchObject({ ambientIntensity: 0.7, wpPalette: null })
      expect(controller.getInstance()).toBe(first)
    } finally {
      controller.unmount()
      html.removeAttribute('data-ag-wp-live')
      html.removeAttribute('data-ag-wp-persona')
      html.style.removeProperty('--ag-wp-glow-0')
      html.style.removeProperty('--ag-wp-prism-1-rgb')
    }
  })

  it('keeps focused idle light moving at low frequency, continues after blur and sleeps only for occlusion', () => {
    document.documentElement.setAttribute('data-ag-cs-perf-mode', 'balanced')
    const { controller, draw } = auraFixture()
    try {
      controller.sync()
      vi.advanceTimersByTime(1800)
      expect(controller.getInstance().sleeping).toBe(false)
      const before = draw.mock.calls.length
      vi.advanceTimersByTime(600)
      expect(draw.mock.calls.length - before).toBeGreaterThan(1)
      expect(draw.mock.calls.length - before).toBeLessThanOrEqual(6)
      window.dispatchEvent(new Event('blur'))
      expect(controller.getInstance().sleeping).toBe(false)
      document.documentElement.setAttribute('data-prism-motion-occluded','1')
      controller.sync()
      expect(controller.getInstance().sleeping).toBe(true)
      const blurred = draw.mock.calls.length
      vi.advanceTimersByTime(1000)
      expect(draw).toHaveBeenCalledTimes(blurred)
      document.documentElement.removeAttribute('data-prism-motion-occluded')
      controller.sync()
      vi.advanceTimersByTime(400)
      expect(draw.mock.calls.length).toBeGreaterThan(blurred)
    } finally { controller.unmount() }
  })

  it.each(['performance', 'eco'])('settles to zero frames in %s and resumes after changing to quality', mode => {
    document.documentElement.setAttribute('data-ag-cs-perf-mode', mode)
    const { controller, draw, setMotion } = auraFixture()
    try {
      controller.sync(); vi.advanceTimersByTime(1800)
      expect(controller.getInstance().sleeping).toBe(true)
      const resting = draw.mock.calls.length
      vi.advanceTimersByTime(1000)
      expect(draw).toHaveBeenCalledTimes(resting)
      document.documentElement.setAttribute('data-ag-cs-perf-mode', 'quality')
      controller.sync(); vi.advanceTimersByTime(500)
      expect(draw.mock.calls.length).toBeGreaterThan(resting)
      setMotion(false); controller.sync()
      const still = draw.mock.calls.length
      vi.advanceTimersByTime(500)
      expect(draw).toHaveBeenCalledTimes(still)
      expect(controller.getInstance().sleeping).toBe(true)
    } finally { controller.unmount() }
  })

  it('does not restart a cleared error halo during an unrelated native synchronization', () => {
    const { controller, draw } = auraFixture()
    try {
      controller.sync(); controller.triggerErrorHalted()
      vi.advanceTimersByTime(1500)
      expect(controller.getInstance().sleepReason).toBe('error-cleared')
      const cleared = draw.mock.calls.length
      controller.sync(); vi.advanceTimersByTime(500)
      expect(draw).toHaveBeenCalledTimes(cleared)
    } finally { controller.unmount() }
  })

  it('re-measures a vertically shifted composer after an animation settles and detaches its listener', () => {
    const queue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { queue.push(callback); return queue.length })
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    document.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
    document.body.innerHTML = '<div data-composer-card data-ag-cs-prism-box="1"></div>'
    const card = document.querySelector<HTMLElement>('[data-composer-card]')!
    let top = 300
    const read = vi.fn(() => new DOMRect(150, top, 400, 80))
    card.getBoundingClientRect = read
    const controller = rimModule.createPrismRimCanvasController({
      isDestroyed: () => false, isDarkTheme: () => false, motionReduced: () => false,
      getMinFrameGapMs: () => 0, getAmbientIntensity: () => 1, getAccentTone: () => 'follow',
      canMountRealCanvas: () => false, getActiveCrystalTrack: () => null,
      setAttrIfChanged: (element: Element, name: string, value: string) => element.setAttribute(name, value),
      runGuardedMut: (callback: () => void) => callback(),
      setCrystalPointerClient: () => undefined, onPointerActivity: () => undefined, onComposerRimUpdate: () => undefined,
    })
    const flush = () => { const batch = queue.splice(0); for (const callback of batch) callback(performance.now()) }
    try {
      controller.rescanNow()
      controller.onPointerMove(new MouseEvent('pointermove', { clientX: 200, clientY: 330 }))
      flush(); read.mockClear()
      top = 450
      window.dispatchEvent(new Event('ag-prism-composer-geom-dirty')); flush()
      expect(read).toHaveBeenCalled()
      controller.teardown(); flush(); read.mockClear()
      window.dispatchEvent(new Event('ag-prism-composer-geom-dirty')); flush()
      expect(read).not.toHaveBeenCalled()
    } finally { controller.teardown() }
  })

  it('refreshes the caret on composer geometry events and stops after unload', () => {
    const controller = new SmoothCaretController(document)
    const schedule = vi.spyOn(controller, 'schedule')
    controller.attach()
    window.dispatchEvent(new Event('ag-prism-composer-geom-dirty'))
    expect(schedule).toHaveBeenCalledWith(false)
    controller.destroy(); schedule.mockClear()
    window.dispatchEvent(new Event('ag-prism-composer-geom-dirty'))
    expect(schedule).not.toHaveBeenCalled()
  })

  it('notifies geometry after real animation completion while preserving the native conversation root', async () => {
    document.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
    document.body.innerHTML = '<section data-conversation-content data-content-phase="active"><div data-composer-card><button>Send</button></div></section>'
    let finish!: () => void
    const finished = new Promise<void>(resolve => { finish = resolve })
    const card = document.querySelector<HTMLElement>('[data-composer-card]')!
    const animate = vi.fn(() => ({ finished, cancel: vi.fn() }))
    card.animate = animate as never
    const changed = vi.fn()
    const controller = streamModule.createStreamChoreographyController({
      isDestroyed: () => false, isMotionStandardOrUltra: () => true, isMotionUltra: () => true,
      isConvRunning: () => false, setAttrIfChanged: (element: Element, name: string, value: string) => element.setAttribute(name, value),
      runGuardedMut: (callback: () => void) => callback(), notifyMascot: () => undefined, onComposerGeomChange: changed,
    })
    controller.triggerSendLaunch(card, null)
    expect(animate).toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
    finish(); await finished; await Promise.resolve()
    expect(changed).toHaveBeenCalledWith('send-launch')
    expect(document.querySelector('[data-conversation-content]')?.getAttribute('style')).toBeNull()
    controller.destroy?.()
  })

  it('marks native approval and notice surfaces reversibly without replacing their owners', () => {
    document.body.innerHTML = '<div><div role="status">Native notice</div><div data-composer-card><div data-composer-overlay><div data-approval-key="fixture"><div id="approval">Native approval<button>Allow</button></div></div></div></div></div>'
    const card = document.getElementById('approval')!
    const button = card.querySelector('button')!
    const layout = new NativePrismLayout(document)
    layout.configure(true)
    expect(card.getAttribute('data-ag-cs-prism-reflect')).toBe('bottom')
    expect(document.querySelector('[role="status"]')?.getAttribute('data-ag-cs-prism-reflect')).toBe('bottom')
    expect(card.querySelector('button')).toBe(button)
    layout.configure(false)
    expect(card.hasAttribute('data-ag-cs-prism-box')).toBe(false)
    expect(card.querySelector('button')).toBe(button)
    layout.destroy()
  })
})

it('accepts a UTF-8 BOM import while retaining prototype and payload validation', () => {
  expect(validateImportedConfigJson('\uFEFF{"palette":"warm"}')).toMatchObject({ ok: true, settings: { palette: 'warm' } })
  expect(validateImportedConfigJson('\uFEFF{"__proto__":{"palette":"warm"}}').ok).toBe(false)
  expect(validateImportedConfigJson('{"palette":"\uFEFFwarm"}').ok).toBe(false)
})
