// @vitest-environment jsdom
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismWindowVisibility } from '../src/theme/client/runtime/window-visibility.ts'

const require = createRequire(import.meta.url)
const { createHomeRippleController } = require('../src/theme/client/runtime/upstream-home-ripple-host.cjs')
const core = require('../src/theme/client/runtime/upstream-ripple-core.cjs')
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  document.getSelection()?.removeAllRanges()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup(fieldEnabled = true, conversation = false) {
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  let now = 1000, seq = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const pending = new Map<number, FrameRequestCallback>()
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { pending.set(++seq, fn); return seq })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id))
  function frame(ms: number) {
    now += ms
    const callbacks = [...pending.values()]
    pending.clear()
    for (const fn of callbacks) fn(now)
  }

  // Harness places the workspace chip beside the card, inside the same full-width seat.
  const hero = document.createElement('div')
  hero.dataset.phase = 'hero'
  hero.innerHTML = `
    <div data-conversation-content data-content-phase="hero"><div data-composer-seat>
      <button aria-haspopup="menu"><svg><path /></svg><span>Workspace</span></button>
      <div data-composer-card="true" tabindex="-1">
        <div data-input-scroll><div data-composer-input="true" role="textbox" contenteditable="true" tabindex="0"><p><span>draft</span></p></div></div>
        <div data-composer-placeholder></div><button data-composer-submit>Send</button>
      </div>
      <div data-ag-cs-home-seat="1"><section data-ag-cs-home-panel><span>Quota</span></section></div>
      <div role="button"><span>Options</span></div>
    </div></div>`
  Object.defineProperties(hero, { clientWidth: { value: 1280 }, clientHeight: { value: 720 } })
  document.body.append(hero)
  const get = (selector: string) => hero.querySelector<HTMLElement>(selector)!
  const blank = get('[data-composer-seat]')
  const mascot = vi.fn(), skimmer = vi.fn(), disturb = vi.fn()
  const draws: { active: boolean; x: number }[] = []
  const bridge = createHomeRippleController({
    homeRootSelector: '[data-phase="hero"]', isDestroyed: () => false, isAllowed: () => fieldEnabled,
    isGlowAllowed: () => true, isConvAllowed: () => conversation, getConvLevel: () => 'full',
    conversationViewSelector: '[data-conversation-content][data-content-phase="active"]', isDarkTheme: () => true,
    motionReduced: () => false, getAmbientIntensity: () => 1, onPointerPressMascot: mascot,
    setAttrIfChanged: (el: Element, key: string, value: string) => {
      if (el.getAttribute(key) !== value) el.setAttribute(key, value)
    },
    rippleCore: {
      ...core,
      createWaveField: () => ({ active: () => false, advance() {}, skimmer, disturb }),
      createGlyphField: () => ({
        mode: '2d', dispose() {}, invalidate() {}, needsDraw: () => false, busy: () => false,
        draw: (_time: number, palette: { aura: { active: boolean; x: number } }) => draws.push({ ...palette.aura }),
      }),
      mountBrandHorizonGlow: () => ({ mode: '2d', dispose() {}, resize() {}, draw() {} }),
    },
  })
  cleanup.push(() => bridge.unmount())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  bridge.sync()
  if (fieldEnabled) vi.spyOn(bridge.getMount().canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 1280, 720))
  frame(2000) // Settle the intro before measuring pointer-driven activity.
  draws.length = 0
  function pointer(target: Element, type: string, x: number, buttons = 0) {
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, clientX: x + 10, clientY: 170, buttons })
    target.dispatchEvent(event)
    return event
  }
  return { hero, get, blank, frame, pointer, skimmer, disturb, mascot, draws, bridge }
}

describe('native home ripple foreground', () => {
  it('binds only to the marked chat surface when a transcript contains an aside and parks for browser holes', () => {
    const { hero, bridge, pointer, disturb } = setup(true, true)
    hero.remove()
    document.body.innerHTML = '<aside data-sidebar-root></aside><main data-prism-conversation-surface><div data-ag-cs-conv-seat="1"><section data-conversation-content data-content-phase="active"><aside>Note</aside><div data-composer-card></div></section></div></main>'
    const surface = document.querySelector('main')!
    bridge.sync()
    expect(surface.querySelector(':scope > [data-ripple-mode="conv"]')).toBe(bridge.getMount().host)
    expect(document.querySelector('aside [data-ripple-mode]')).toBeNull()
    const before = disturb.mock.calls.length
    for (const el of surface.querySelectorAll('aside, [data-composer-card]')) expect(pointer(el, 'pointerdown', 200).defaultPrevented).toBe(false)
    expect(disturb).toHaveBeenCalledTimes(before)
    surface.setAttribute('data-has-browser-hole', 'true')
    bridge.sync()
    expect(document.querySelector('[data-ag-cs-conv-ripple-host]')).toBeNull()
    surface.removeAttribute('data-has-browser-hole')
    bridge.sync()
    expect(surface.getAttribute('data-ag-cs-conv-ripple-host')).toBe('1')
  })

  it('tracks a fast card sweep with a gentle aura, then resumes skimmers on open space', () => {
    const { get, pointer, frame, blank, draws, skimmer, bridge } = setup()
    const text = get('[data-composer-input] span')
    for (let i = 0; i < 60; i++) {
      pointer(text, 'pointermove', 400 + i * 12)
      frame(1000 / 300)
    }
    expect(skimmer).not.toHaveBeenCalled()
    expect(draws.length).toBeGreaterThanOrEqual(2)
    expect(draws.length).toBeLessThanOrEqual(10)
    expect(draws.at(-1)?.active).toBe(true)
    expect(draws.at(-1)?.x).toBeGreaterThan(900)
    expect(vi.getTimerCount()).toBe(0)

    pointer(blank, 'pointermove', 50)
    expect(skimmer).not.toHaveBeenCalled() // Do not bridge the card with a synthetic wave.
    frame(4)
    pointer(blank, 'pointermove', 105)
    expect(skimmer).toHaveBeenCalledOnce()
    frame(1250)
    expect(draws.at(-1)?.active).toBe(false)
    expect(bridge.getMount().sleeping).toBe(true)
  })

  it('stays at the gentle cadence while a press rests on the editor', () => {
    const { get, pointer, frame, draws } = setup()
    const text = get('[data-composer-input] span')
    pointer(text, 'pointermove', 60)
    frame(40)
    expect(draws).toHaveLength(1)
    pointer(text, 'pointerdown', 60, 1)
    for (let i = 0; i < 6; i++) frame(4)
    expect(draws).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
    frame(12)
    expect(draws).toHaveLength(2)
  })

  it('leaves editor focus, selection and event propagation to Harness, even when dragging out', () => {
    const { get, pointer, blank, skimmer, disturb, mascot } = setup()
    const editor = get('[data-composer-input]'), text = get('[data-composer-input] span')
    editor.focus()
    const selection = document.getSelection()!
    selection.setBaseAndExtent(text.firstChild!, 1, text.firstChild!, 4)
    const received = vi.fn()
    document.body.addEventListener('pointerdown', received, { once: true })
    const down = pointer(text, 'pointerdown', 50, 1)
    expect(down.defaultPrevented).toBe(false)
    expect(received).toHaveBeenCalledWith(down)
    pointer(text, 'pointermove', 64, 1)
    pointer(blank, 'pointermove', 180, 1)
    pointer(blank, 'pointermove', 330, 1)
    expect(document.activeElement).toBe(editor)
    expect(selection.toString()).toBe('raf')
    expect(skimmer).not.toHaveBeenCalled()
    expect(disturb).not.toHaveBeenCalled()
    expect(mascot).not.toHaveBeenCalled()
    pointer(blank, 'pointerup', 330)
    pointer(blank, 'pointermove', 350)
    expect(skimmer).not.toHaveBeenCalled()
    pointer(blank, 'pointermove', 420)
    expect(skimmer).toHaveBeenCalledOnce()
  })

  it('skips card padding, panel contents and nested controls but accepts a primary press in the seat margin', () => {
    const { get, pointer, blank, disturb, skimmer, mascot } = setup()
    const chip = get('button[aria-haspopup]'), clicked = vi.fn()
    chip.addEventListener('click', clicked)
    for (const selector of ['[data-composer-card]', '[data-composer-placeholder]', '[data-composer-submit]',
      '[data-ag-cs-home-panel] span', 'button path', '[role="button"] span']) {
      const target = get(selector)
      pointer(target, 'pointermove', 40)
      pointer(target, 'pointermove', 150)
      pointer(target, 'pointerdown', 150, 1)
    }
    chip.click()
    expect(clicked).toHaveBeenCalledOnce()
    expect(skimmer).not.toHaveBeenCalled()
    expect(disturb).not.toHaveBeenCalled()
    expect(mascot).not.toHaveBeenCalled()
    pointer(blank, 'pointerdown', 70, 1)
    expect(disturb).toHaveBeenCalledExactlyOnceWith(70 / core.RIPPLE.cellWidth, 150 / core.RIPPLE.cellHeight, undefined)
    expect(mascot).toHaveBeenCalledExactlyOnceWith(80)
  })

  it('filters foreground presses before the glow-only mascot fallback', () => {
    const { get, pointer, blank, mascot } = setup(false)
    pointer(get('button span'), 'pointerdown', 90, 1)
    expect(mascot).not.toHaveBeenCalled()
    pointer(blank, 'pointerdown', 100, 1)
    expect(mascot).toHaveBeenCalledExactlyOnceWith(110)
  })

  it('keeps blur live at 79% coverage, sleeps at 80% and resumes with the same mount', async () => {
    const { bridge, pointer, blank, get, disturb, frame } = setup()
    const mount = bridge.getMount()
    let coveredRatio = .79
    const visibility = new PrismWindowVisibility(document, async () => ({ available: true as const, minimized: false, coveredRatio }))
    cleanup.push(() => visibility.destroy())
    visibility.configure(true)
    window.dispatchEvent(new Event('blur'))
    await vi.advanceTimersByTimeAsync(0)
    pointer(blank, 'pointerdown', 100, 1)
    expect(disturb).toHaveBeenCalledOnce()
    coveredRatio = .8
    await vi.advanceTimersByTimeAsync(1000)
    expect(mount.sleeping).toBe(true)
    pointer(blank, 'pointerdown', 110, 1)
    pointer(get('button span'), 'pointermove', 120)
    expect(disturb).toHaveBeenCalledOnce()
    expect(mount.sleeping).toBe(true)
    coveredRatio = .2
    await vi.advanceTimersByTimeAsync(1000)
    expect(bridge.getMount()).toBe(mount)
    expect(mount.sleeping).toBe(false)
    frame(40)
    pointer(blank, 'pointerdown', 130, 1)
    expect(disturb).toHaveBeenCalledTimes(2)
  })
})
