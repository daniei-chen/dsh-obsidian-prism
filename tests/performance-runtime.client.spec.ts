// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import perf from '../src/theme/client/runtime/adaptation-upstream/host-perf-accelerator.cjs'
import media from '../src/theme/client/runtime/adaptation-upstream/host-media-reclaim.cjs'
import { create as createPerformance } from '../src/theme/client/deferred/adaptation-performance.ts'
import { createNativePerformanceDomBus } from '../src/theme/client/runtime/native-performance-dom.ts'
import type { NativeFeatureConfig } from '../src/theme/client/runtime/native-adaptation.ts'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'
import { PrismWindowVisibility } from '../src/theme/client/runtime/window-visibility.ts'

const disposers: Array<() => void> = []
const intersections: FakeIntersectionObserver[] = []
class FakeIntersectionObserver {
  targets = new Set<Element>()
  constructor(readonly receive: IntersectionObserverCallback) { intersections.push(this) }
  observe(target: Element) { this.targets.add(target) }
  unobserve(target: Element) { this.targets.delete(target) }
  disconnect() { this.targets.clear() }
  outside(target: Element) { this.receive([{ target, isIntersecting: false } as IntersectionObserverEntry], this as never) }
}
const own = <T extends { destroy(): unknown }>(controller: T): T => { disposers.push(() => controller.destroy()); return controller }
const settle = () => vi.advanceTimersByTimeAsync(250)

function image({ width = 900, height = 700, complete = true, decoding = null as string | null } = {}) {
  const img = document.createElement('img')
  img.src = 'http://127.0.0.1/fixture.png'
  Object.defineProperties(img, {
    complete: { configurable: true, value: complete },
    naturalWidth: { configurable: true, value: width }, naturalHeight: { configurable: true, value: height },
    // jsdom does not implement HTMLImageElement.decoding reflection. Exercise
    // Chromium's reflected property explicitly, including its absent default.
    decoding: { configurable: true, get() { return this.getAttribute('decoding') ?? 'auto' },
      set(value: string) { this.setAttribute('decoding', value) } },
  })
  if (decoding !== null) img.setAttribute('decoding', decoding)
  document.querySelector('[data-conversation-content]')!.append(img)
  return img
}

function integration() {
  const config: NativeFeatureConfig = { doc: document, win: window, enabled: true,
    read: () => undefined, restart() {}, locale: 'en', settings: normalizePrismSettings({ hostPerf: 'on' }) }
  return { config, controller: own(createPerformance(config)) }
}

function directPerf(streaming = () => false) {
  const bus = createNativePerformanceDomBus(document, streaming)
  const controller = perf.mountHostPerfAccelerator({ doc: document, root: window, domBus: bus,
    isStreaming: streaming, config: { hostPerf: 'on' } })
  disposers.push(() => { controller.destroy(); bus.dispose() })
  return controller
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  document.body.innerHTML = '<main data-conversation-content><div data-chat-flow><div data-chat-flow-kind="user">first</div><div data-chat-flow-kind="assistant">second</div><div data-chat-flow-kind="user">third</div><div data-chat-flow-kind="assistant">fourth</div></div></main><div data-composer-card><div data-composer-input contenteditable="true"></div></div>'
})
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
  document.body.innerHTML = ''
  for (const attr of ['data-prism-motion-occluded', 'data-ag-cs-stream-active', 'data-ag-cs-perf-mode']) document.documentElement.removeAttribute(attr)
  intersections.length = 0
})

describe('native media decoding and paired performance lifetime', () => {
  it.each([null, 'auto', 'sync', ''] as const)('restores exact reflected decoding ownership (%s) without changing sources or layout', decoding => {
    const img = image({ decoding })
    img.style.width = '480px'; img.setAttribute('loading', 'lazy')
    const original = img.outerHTML
    const controller = own(media.mountHostMediaReclaim({ doc: document, root: window, config: { hostPerf: 'on' } }))
    expect(img.getAttribute('decoding')).toBe('async')
    controller.destroy()
    expect(img.outerHTML).toBe(original)
    expect(controller.getStatus()).toMatchObject({ observedCount: 0, hintedCount: 0, reclaimedCount: 0 })
  })

  it('leaves an existing async hint and a later native decoding edit untouched', () => {
    const preexisting = image({ decoding: 'async' })
    const changed = image({ decoding: 'auto' })
    const controller = own(media.mountHostMediaReclaim({ doc: document, root: window }))
    changed.decoding = 'sync'
    controller.destroy()
    expect(preexisting.decoding).toBe('async')
    expect(changed.decoding).toBe('sync')
  })

  it('uses native conversation ancestry when an image adapter has no closest method', () => {
    const img = image()
    Object.defineProperty(img, 'closest', { value: undefined })
    expect(media.isTargetMediaImg(img)).toBe(true)
    document.body.append(img)
    expect(media.isTargetMediaImg(img)).toBe(false)
  })

  it('syncs both controllers on live disable/re-enable and releases all media hints on disposal', async () => {
    const img = image()
    const { config, controller } = integration()
    expect(img.decoding).toBe('async')
    controller.configure({ ...config, settings: { ...config.settings, hostPerf: 'off' } })
    expect(img.hasAttribute('decoding')).toBe(false)
    expect(document.getElementById(perf.STYLE_ID)).toBeNull()
    controller.configure(config)
    expect(img.decoding).toBe('async')
    controller.destroy()
    const late = image()
    late.dispatchEvent(new Event('load'))
    await settle()
    expect(img.hasAttribute('decoding')).toBe(false)
    expect(late.hasAttribute('decoding')).toBe(false)
  })

  it.each(['gif', 'picture', 'srcset', 'sticker-class', 'sticker-alt', 'sticker-rendered', 'sticker-file', 'small', 'loading', 'broken', 'outside'] as const)('excludes %s media without mutating its source', kind => {
    const img = image({ decoding: 'sync' })
    if (kind === 'gif') img.src = 'http://127.0.0.1/animation.GIF?x=1'
    if (kind === 'srcset') img.srcset = 'http://127.0.0.1/responsive.png 2x'
    if (kind === 'picture') { const picture = document.createElement('picture'); img.before(picture); picture.append(img) }
    if (kind === 'sticker-class') img.className = 'agy-ema-sticker'
    if (kind === 'sticker-alt') img.alt = ' EMa:wave '
    if (kind === 'sticker-rendered') img.setAttribute('data-agy-ema-rendered', '')
    if (kind === 'sticker-file') img.setAttribute('data-agy-ema-file', '')
    if (kind === 'small') Object.defineProperty(img, 'naturalWidth', { value: 100 })
    if (kind === 'loading') Object.defineProperty(img, 'complete', { value: false })
    if (kind === 'broken') Object.defineProperty(img, 'naturalWidth', { value: 0 })
    if (kind === 'outside') document.body.append(img)
    const source = img.getAttribute('src')
    const controller = own(media.mountHostMediaReclaim({ doc: document, root: window }))
    expect(controller.getStatus().hintedCount).toBe(0)
    expect(img.decoding).toBe('sync')
    expect(img.getAttribute('src')).toBe(source)
  })

  it('retains exact large-data/pixel thresholds and processes completed load events', async () => {
    const pending = image({ complete: false })
    const threshold = image({ width: 600, height: 600 })
    const data = image({ width: 10, height: 10 })
    data.setAttribute('src', 'data:image/png;base64,' + 'A'.repeat(120000 - 'data:image/png;base64,'.length))
    const { controller } = integration()
    expect(pending.hasAttribute('decoding')).toBe(false)
    expect(threshold.decoding).toBe('async')
    expect(data.decoding).toBe('async')
    Object.defineProperty(pending, 'complete', { value: true })
    pending.dispatchEvent(new Event('load'))
    expect(pending.decoding).toBe('async')
    pending.remove()
    await settle()
    expect(pending.hasAttribute('decoding')).toBe(false)
    controller.destroy()
    expect(threshold.hasAttribute('decoding')).toBe(false)
  })

  it('restores removed route images, discovers replacements and never swaps native image URLs', async () => {
    const old = image({ decoding: 'sync' })
    integration()
    document.querySelector('[data-conversation-content]')!.remove()
    document.body.insertAdjacentHTML('afterbegin', '<main data-conversation-content><div data-chat-flow></div></main>')
    const replacement = image()
    await settle()
    expect(old.decoding).toBe('sync')
    expect(replacement.decoding).toBe('async')
    expect(replacement.src).toBe('http://127.0.0.1/fixture.png')
    expect(replacement.hasAttribute('data-ag-hp-media-offloaded')).toBe(false)
  })
})

describe('native performance boundaries and delayed callbacks', () => {
  it('retires collapsed containment when an existing descendant gains native message identity', async () => {
    const fold = document.createElement('section')
    fold.setAttribute('aria-expanded', 'false'); fold.innerHTML = '<div>late native seat</div>'; document.body.append(fold)
    directPerf()
    const io = intersections.at(-1)!
    io.outside(fold)
    expect(fold.getAttribute('data-ag-hp-offscreen')).toBe('1')
    fold.firstElementChild!.setAttribute('data-chat-flow-kind', 'assistant')
    await settle()
    expect(fold.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    expect(io.targets.has(fold)).toBe(false)
  })

  it('keeps active-turn and running indicators out of historical/offscreen pause and clears history on settlement', async () => {
    let running = true
    const flow = document.querySelector('[data-chat-flow]')!
    flow.children[0]!.innerHTML = '<span class="animate-pulse"></span>'
    flow.children[1]!.innerHTML = '<span class="animate-pulse" data-prism-session-running></span>'
    flow.children[3]!.innerHTML = '<span class="animate-pulse"></span>'
    const controller = directPerf(() => running)
    const io = intersections.at(-1)!
    const [history, activeIndicator, latest] = [...flow.querySelectorAll('span')]
    for (const node of [history!, activeIndicator!, latest!]) io.outside(node)
    expect(controller.getStatus().histTurnsCount).toBe(1)
    expect(history!.getAttribute('data-ag-hp-offscreen')).toBe('1')
    expect(activeIndicator!.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    expect(latest!.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    running = false; controller.scanNow()
    expect(document.querySelector('[data-ag-hp-hist]')).toBeNull()
    expect(latest!.getAttribute('data-ag-hp-offscreen')).toBe('1')
    await settle()
  })

  it('ignores a retired turn observer and its cancelled frame after a route remount', () => {
    const observations: Array<{ receive: MutationCallback; targets: Set<Node> }> = []
    class ControlledMutationObserver {
      item: typeof observations[number]
      constructor(receive: MutationCallback) { this.item = { receive, targets: new Set() }; observations.push(this.item) }
      observe(target: Node) { this.item.targets.add(target) }
      disconnect() { this.item.targets.clear() }
      takeRecords() { return [] }
    }
    const frames = new Map<number, FrameRequestCallback>()
    let nextFrame = 0
    vi.stubGlobal('MutationObserver', ControlledMutationObserver)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(run => { frames.set(++nextFrame, run); return nextFrame })
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const controller = own(perf.mountHostPerfAccelerator({ doc: document, root: window, isStreaming: () => true }))
    const flow = document.querySelector('[data-chat-flow]')!
    const retired = observations.find(item => item.targets.has(flow))!
    retired.receive([], {} as MutationObserver)
    expect(frames.size).toBe(1)
    flow.replaceWith(document.createElement('div'))
    controller.scanNow()
    expect(cancel).toHaveBeenCalledWith(1)
    const scans = vi.spyOn(document, 'querySelector')
    frames.get(1)!(0)
    retired.receive([], {} as MutationObserver)
    expect(scans).not.toHaveBeenCalled()
    expect(frames.size).toBe(1)
  })

  it('ignores obsolete intersection deliveries after disable/re-enable', () => {
    const pulse = document.createElement('span'); pulse.className = 'animate-pulse'; document.body.append(pulse)
    const controller = directPerf()
    const retired = intersections.at(-1)!
    controller.sync({ hostPerf: 'off' }); controller.sync({ hostPerf: 'on' })
    retired.outside(pulse)
    expect(pulse.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    intersections.at(-1)!.outside(pulse)
    expect(pulse.getAttribute('data-ag-hp-offscreen')).toBe('1')
  })

  it('continues under blur and idle, then respects the native 79%/80% coverage boundary without touching optical globals', async () => {
    const pause = vi.fn(), resume = vi.fn()
    vi.stubGlobal('__agPrismRippleHost', { pause, resume })
    vi.stubGlobal('__agPrismLivingStage', { pause, resume })
    let coveredRatio = .79
    const visibility = own(new PrismWindowVisibility(document, async () => ({ available: true, minimized: false, coveredRatio })))
    const controller = directPerf()
    controller.sync({ hostPerf: 'on', performanceMode: 'performance' })
    visibility.configure(true)
    window.dispatchEvent(new Event('blur'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
    coveredRatio = .8
    await vi.advanceTimersByTimeAsync(1000)
    expect(document.documentElement.getAttribute('data-ag-hp-blur')).toBe('1')
    window.dispatchEvent(new Event('focus'))
    expect(document.documentElement.getAttribute('data-ag-hp-blur')).toBe('1')
    coveredRatio = .2
    await vi.advanceTimersByTimeAsync(1000)
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
    expect(pause).not.toHaveBeenCalled(); expect(resume).not.toHaveBeenCalled()
  })

  it('cancels queued private-bus batches and media load listeners on final disposal', async () => {
    const { controller } = integration()
    const img = image()
    await Promise.resolve()
    controller.destroy()
    const query = vi.spyOn(document, 'querySelectorAll')
    img.dispatchEvent(new Event('load'))
    await settle()
    expect(query).not.toHaveBeenCalled()
    expect(img.hasAttribute('decoding')).toBe(false)
    expect(document.querySelector('[data-ag-hp-offscreen],[data-ag-hp-hist]')).toBeNull()
  })
})
