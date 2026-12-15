// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPrismDomObserver } from '../src/theme/client/runtime/dom-observation.ts'
import { PrismRimCanvasController, resolveRimStops } from '../src/theme/client/runtime/prism-rim-canvas.ts'

const html = document.documentElement
const fallback = 'data-ag-cs-prism-fallback'
const reflect = 'data-ag-cs-prism-reflect'
const hook = () => (window as Window & { __agPrismRimSync?: () => void }).__agPrismRimSync
const options = { enabled: true, colorScheme: 'dark', palette: 'obsidian', accent: 'follow', ambientMul: 1 } as const
const frames = new Map<number, FrameRequestCallback>()
let id = 0
let cleanUp: () => void
function frame(time = 100) {
  const batch = [...frames.values()]
  frames.clear()
  for (const callback of batch) callback(time)
}
function move(x = 140, y = 405, target: Element = document.body) {
  target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }))
}
function publish(detail?: Record<string, string>) {
  window.dispatchEvent(new CustomEvent('ag-prism-wp-vars-updated', { detail }))
}
function gradient(...args: number[]) {
  const stops: [number, string][] = []
  return { args, stops, addColorStop(offset: number, color: string) { stops.push([offset, color]) } }
}
function context() {
  const strokes: { width: number; alpha: number; gradient: ReturnType<typeof gradient> }[] = []
  const masks: number[][] = []
  const stack: [number, string][] = []
  return {
    strokes, masks, globalAlpha: 1, globalCompositeOperation: 'source-over', lineWidth: 1,
    fillStyle: gradient(), strokeStyle: gradient(),
    createRadialGradient: vi.fn(gradient), createLinearGradient: vi.fn(gradient),
    beginPath() {}, clip() {}, fill() {}, moveTo() {}, lineTo() {}, closePath() {},
    clearRect: vi.fn(), roundRect: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    save() { stack.push([this.globalAlpha, this.globalCompositeOperation]) },
    restore() { [this.globalAlpha, this.globalCompositeOperation] = stack.pop()! },
    fillRect() { if (this.globalCompositeOperation === 'destination-in') masks.push(this.fillStyle.args) },
    stroke() { strokes.push({ width: this.lineWidth, alpha: this.globalAlpha, gradient: this.strokeStyle }) },
  }
}

function mount(initial: ReturnType<typeof context> | null = context(), config: Parameters<PrismRimCanvasController['configure']>[0] = options) {
  document.body.innerHTML = '<div data-sidebar-root></div><main data-prism-center-column><section data-conversation-content><div data-composer-card data-ag-cs-prism-box="1"></div></section></main>'
  const card = document.querySelector<HTMLElement>('[data-composer-card]')!
  card.getBoundingClientRect = vi.fn(() => new DOMRect(100, 400, 300, 80))
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(initial as unknown as CanvasRenderingContext2D)
  const bus = createPrismDomObserver(document)
  const sizes = new Set<Element>()
  const controller = new PrismRimCanvasController(document, true, bus.subscribe, {
    ...bus,
    observeSize: element => { sizes.add(element); return () => { sizes.delete(element) } },
  })
  cleanUp = () => { controller.destroy(); bus.dispose() }
  controller.configure(config)
  controller.attach()
  return { card, controller, sizes, getContext, drain: bus.drainMutations, canvas: () => card.querySelector('canvas')! }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frames.set(++id, fn); return id })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  vi.stubGlobal('devicePixelRatio', 1)
})
afterEach(() => {
  cleanUp?.()
  frames.clear()
  document.body.replaceChildren()
  for (const attr of ['data-ag-prism-wallpaper', 'data-ag-prism-wallpaper-hole', 'data-ag-wp-tint', 'data-ag-cs-corners', 'style']) html.removeAttribute(attr)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('repaints a stationary rim from reconciled root colors, event detail, neutral tint and native browser holes', () => {
  html.setAttribute('data-ag-prism-wallpaper', 'on')
  html.setAttribute('data-ag-wp-tint', '1')
  const colors = ['#220022', '#446644', '#661166', '#884488']
  colors.forEach((color, i) => html.style.setProperty('--ag-wp-prism-' + i, color))
  html.style.setProperty('--ag-wp-glow-0', '#112233')
  const ctx = context()
  const { canvas, drain, controller } = mount(ctx, { ...options, accent: 'mono' })
  move(); frame()
  const cv = canvas()
  expect(ctx.strokes.map(s => s.width)).toEqual([4.2, 1.85, 1.15])
  expect(ctx.strokes[2].alpha).toBeCloseTo(0.96)
  expect(ctx.strokes[0].gradient.stops.slice(1)).toEqual([[0.1, '#112233'], [0.34, colors[1]], [0.6, colors[2]], [0.85, colors[3]], [1, '#88448800']])
  publish()
  expect(frames.size).toBe(0)
  html.style.setProperty('--ag-wp-glow-0', '#abcdef')
  publish(); frame()
  expect(ctx.strokes.at(-3)?.gradient.stops[1]).toEqual([0.1, '#abcdef'])
  publish({ glow0: '#123456', sp1: '#778899', prism2: '#008888', glow3: '#ababab' }); frame()
  expect(ctx.strokes.at(-3)?.gradient.stops[1]).toEqual([0.1, '#123456'])
  html.setAttribute('data-ag-prism-wallpaper-hole', 'true'); drain(); frame()
  expect(ctx.strokes.at(-1)?.alpha).toBeCloseTo(0.58)
  expect(ctx.strokes.at(-1)?.gradient.stops[1]).toEqual([0.28, '#E2E8F0'])
  html.removeAttribute('data-ag-prism-wallpaper-hole'); drain(); frame()
  expect(ctx.strokes.at(-3)?.width).toBe(4.2)
  controller.configure({ ...options, colorScheme: 'light' }); frame()
  expect(ctx.strokes.at(-1)?.gradient.stops).toEqual([[0, '#abcdef'], [0.28, colors[1]], [0.58, colors[2]], [0.86, colors[3]], [1, '#88448800']])
  controller.configure(options); frame()
  html.setAttribute('data-ag-wp-tint', '0'); drain(); frame()
  expect(ctx.strokes.at(-1)?.gradient.stops[1][1]).toContain('218,226,240')
  html.removeAttribute('data-ag-prism-wallpaper'); drain(); frame()
  expect(ctx.strokes.at(-1)?.gradient.stops[1][1]).toBe('#4285F4')
  expect(canvas()).toBe(cv)
})

it('uses the beta.10 light spectrum for each accent in both renderers', () => {
  const ctx = context()
  const { controller } = mount(ctx)
  move()
  for (const [palette, accent, colors] of [
    ['obsidian', 'follow', ['#0EA5E9', '#2563EB', '#7C3AED', '#E11D48', '#D97706', '#D9770600']],
    ['warm', 'follow', ['#F59E0B', '#D97706', '#EA580C', '#C25934', '#C2593400']],
    ['obsidian', 'cobalt', ['#0EA5E9', '#0284C7', '#2563EB', '#4F46E5', '#4F46E500']],
    ['obsidian', 'iris', ['#8B5CF6', '#7C3AED', '#9333EA', '#DB2777', '#DB277700']],
    ['obsidian', 'amber', ['#F59E0B', '#D97706', '#EA580C', '#B45309', '#B4530900']],
    ['obsidian', 'mono', ['#334155', '#475569', '#64748B', '#94A3B8', '#94A3B800']],
  ] as const) {
    controller.configure({ ...options, colorScheme: 'light', palette, accent })
    frame()
    const stroke = ctx.strokes.at(-1)!
    expect(stroke.width).toBe(1.55)
    expect(stroke.gradient.args.at(-1)).toBe(220)
    expect(stroke.gradient.stops.map(([, color]) => color)).toEqual(colors)
    expect(stroke.gradient.stops).toEqual(resolveRimStops(palette, accent, 'light'))
  }
})

it('reverses a live mask, respects native scroll padding and prunes the closing picker synchronously', () => {
  const ctx = context()
  const { card, canvas, drain, controller, sizes } = mount(ctx)
  const original = canvas()
  const sync = hook()!
  card.setAttribute(reflect, 'top')
  sync()
  move(140, 100); frame()
  expect(ctx.masks).toEqual([[0, 0, 0, 82]])
  expect(ctx.scale).toHaveBeenCalled()
  card.setAttribute(reflect, 'bottom'); drain(); frame()
  expect(original.style.display).toBe('none')
  move(140, 460); frame()
  expect(ctx.masks.at(-1)).toEqual([0, 82, 0, 0])
  card.setAttribute('data-prism-scroll-native', '')
  sync(); frame()
  expect(canvas()).toBe(original)
  expect(original.width).toBe(300)
  expect(ctx.masks.at(-1)).toEqual([0, 80, 0, 0])
  move(140, 780); frame()
  expect(original.style.display).toBe('')
  card.removeAttribute(reflect); drain(); frame()
  expect(original.style.display).toBe('none')
  expect(sizes.has(card)).toBe(true)
  card.removeAttribute('data-ag-cs-prism-box')
  sync()
  expect(card.querySelector('canvas')).toBeNull()
  expect(original.width).toBe(0)
  expect(sizes.has(card)).toBe(false)
  controller.destroy()
  expect(hook()).toBeUndefined()
  expect(sizes.size).toBe(0)
  card.setAttribute('data-ag-cs-prism-box', '1')
  sync(); frame()
  expect(card.querySelector('canvas')).toBeNull()
})

it('moves the mirror wash to the last two visible plans and releases all shared observers', () => {
  const observed = new Set<Element>()
  let notify: (target: Element, visible: boolean) => void
  vi.stubGlobal('IntersectionObserver', class {
    constructor(receive: (entries: Partial<IntersectionObserverEntry>[]) => void) {
      notify = (target, isIntersecting) => receive([{ target, isIntersecting, boundingClientRect: target.getBoundingClientRect() }])
    }
    observe(el: Element) { observed.add(el) }
    unobserve(el: Element) { observed.delete(el) }
    disconnect() { observed.clear() }
  })
  const ctx = context()
  const { drain, sizes, controller } = mount(ctx)
  const plans = Array.from({ length: 3 }, (_, i) => {
    const plan = document.querySelector('main')!.appendChild(document.createElement('div'))
    plan.dataset.testid = 'step-plan'
    plan.getBoundingClientRect = () => new DOMRect(100, 60 + i * 60, 300, 50)
    return plan
  })
  const active = () => plans.filter(plan => plan.matches('[data-ag-cs-prism-mirror="1"]') && plan.querySelector('canvas'))
  drain(); move(140, 155); frame()
  expect(observed.size).toBe(3)
  expect(active()).toEqual(plans.slice(1))
  expect(ctx.strokes.map(s => s.width)).toEqual([1.35, 1.35])
  expect(ctx.createRadialGradient.mock.results.some(r => r.value.stops[0][1] === 'rgba(238,245,255,0.0680)')).toBe(true)
  plans.forEach(plan => notify(plan, true))
  notify!(plans[2], false); drain(); frame()
  expect(active()).toEqual(plans.slice(0, 2))
  expect(plans[2].querySelector('canvas')).toBeNull()
  expect(sizes.has(plans[2])).toBe(false)
  controller.destroy()
  expect(observed.size).toBe(0)
  expect(document.querySelector('[data-ag-cs-prism-mirror], canvas')).toBeNull()
})

it('activates the composer fallback without a mutation loop and recovers on a stationary rescan', () => {
  const { card, getContext, canvas, drain } = mount(null)
  move(); frame()
  expect(card.querySelector('canvas')).toBeNull()
  expect(card.getAttribute(fallback)).toBe('1')
  expect(card.style.getPropertyValue('--ag-px')).toBe('40.0px')
  expect(drain()).toHaveLength(0)
  expect(frames.size).toBe(0)
  const ctx = context()
  getContext.mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  hook()!(); frame()
  expect(card.hasAttribute(fallback)).toBe(false)
  expect(card.style.getPropertyValue('--ag-px')).toBe('')
  expect(card.querySelectorAll('canvas')).toHaveLength(1)
  expect(canvas().width).toBe(302)
  expect(ctx.strokes).toHaveLength(1)
})

it('drops stale gradients on context loss, restores the same canvas, and ignores late recovery after destroy', () => {
  const first = context()
  const { card, canvas, getContext, controller } = mount(first)
  move(); frame()
  const cv = canvas()
  const lost = new Event('contextlost', { cancelable: true })
  cv.dispatchEvent(lost); frame()
  expect(lost.defaultPrevented).toBe(false)
  expect(cv.style.display).toBe('none')
  expect(card.hasAttribute(fallback)).toBe(true)
  const restored = context()
  getContext.mockReturnValue(restored as unknown as CanvasRenderingContext2D)
  cv.dispatchEvent(new Event('contextrestored')); frame()
  expect(canvas()).toBe(cv)
  expect(card.hasAttribute(fallback)).toBe(false)
  expect(restored.strokes).toHaveLength(1)
  expect(restored.strokes[0].gradient).not.toBe(first.strokes[0].gradient)
  expect(cv.style.display).toBe('')
  controller.destroy()
  cv.dispatchEvent(new Event('contextrestored'))
  expect(frames.size).toBe(0)
  expect(cv.isConnected).toBe(false)
})

it.each(['leave', 'sidebar'])('clears a throttled frame on %s, retains cleared backing for 15 s and releases on blur', exit => {
  const { canvas } = mount(context(), { ...options, targetFps: '60' })
  move(); frame(100)
  const cv = canvas()
  move(150); frame(106)
  expect(frames.size).toBe(1)
  if (exit === 'leave') html.dispatchEvent(new Event('pointerleave'))
  else move(110, 401, document.querySelector('[data-sidebar-root]')!)
  frame(108)
  expect(frames.size).toBe(0)
  expect(cv.style.display).toBe('none')
  vi.advanceTimersByTime(14999)
  expect(cv.width).toBe(302)
  vi.advanceTimersByTime(1)
  expect([cv.width, cv.height]).toEqual([0, 0])
  move(); frame(15200)
  expect(cv.width).toBe(302)
  window.dispatchEvent(new Event('blur'))
  expect([cv.width, cv.height]).toEqual([0, 0])
  expect(frames.size).toBe(0)
})

it('cancels idle release on re-entry and repaints at the same position after being hidden', () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const { canvas } = mount()
  move(); frame()
  const cv = canvas()
  html.dispatchEvent(new Event('pointerleave')); frame()
  vi.advanceTimersByTime(1000)
  move(); frame(1100)
  vi.advanceTimersByTime(14000)
  expect(cv.width).toBe(302)
  hidden.mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(cv.width).toBe(0)
  expect(frames.size).toBe(0)
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange')); frame(15100)
  expect(canvas()).toBe(cv)
  expect(cv.width).toBe(302)
  expect(cv.style.display).toBe('')
})

it('refreshes position with active size observation and invalidates a changed corner without editor animation churn', () => {
  const ctx = context()
  const { card, sizes, drain } = mount(ctx)
  expect(sizes.has(document.querySelector('[data-conversation-content]')!)).toBe(true)
  const editor = card.appendChild(document.createElement('span'))
  editor.setAttribute('contenteditable', 'true')
  drain()
  move(); frame(100)
  expect(ctx.translate).toHaveBeenLastCalledWith(41, 6)
  editor.dispatchEvent(new Event('animationend', { bubbles: true }))
  move(140.25, 405.25)
  expect(frames.size).toBe(0)
  card.getBoundingClientRect = vi.fn(() => new DOMRect(120, 400, 300, 80))
  move(142); frame(600)
  expect(ctx.translate).toHaveBeenLastCalledWith(23, 6)
  card.style.borderTopLeftRadius = '18px'
  html.setAttribute('data-ag-cs-corners', 'round'); drain(); frame(630)
  expect(ctx.roundRect.mock.calls.at(-1)?.[4]).toBe(18)
})

it('keeps event colors when the same wallpaper activation reaches the root observer later', () => {
  const ctx = context()
  const { drain } = mount(ctx)
  move(); frame()
  html.setAttribute('data-ag-prism-wallpaper', 'on')
  html.setAttribute('data-ag-wp-tint', '1')
  publish({ glow0: '#aabbcc', glow1: '#112233', glow2: '#445566', glow3: '#778899' })
  drain(); frame(); frame()
  expect(ctx.strokes.at(-3)?.gradient.stops[1]).toEqual([0.1, '#aabbcc'])
  html.setAttribute('data-ag-cs-corners', 'round'); drain(); frame()
  expect(ctx.strokes.at(-1)?.width).toBe(1.15)
  html.setAttribute('data-ag-prism-wallpaper-hole', '1'); drain(); frame()
  expect(ctx.strokes.at(-1)?.gradient.stops[1]).toEqual([0.24, '#4285F4'])
})

it('coalesces deferred wallpaper reads and cancels stale work when a full event or teardown intervenes', () => {
  html.setAttribute('data-ag-prism-wallpaper', 'on')
  html.setAttribute('data-ag-wp-tint', '1')
  const ctx = context()
  const { controller } = mount(ctx)
  move(); frame()
  const read = vi.spyOn(window, 'getComputedStyle')
  publish(); publish()
  expect(read).not.toHaveBeenCalled()
  frame()
  expect(read).toHaveBeenCalledTimes(1)
  publish()
  publish({ glow0: '#222222', glow1: '#333333', glow2: '#444444', glow3: '#555555' })
  frame(); frame()
  expect(ctx.strokes.at(-3)?.gradient.stops[1]).toEqual([0.1, '#222222'])
  publish()
  controller.destroy()
  expect(frames.size).toBe(0)
  publish()
  expect(frames.size).toBe(0)
})
