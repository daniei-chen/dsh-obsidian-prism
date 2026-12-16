// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createPrismDomObserver,
  type PrismDomObservation,
  type PrismDomReceiver,
  type PrismDomSubscribe,
} from '../src/theme/client/runtime/dom-observation.ts'
import { OmniController } from '../src/theme/client/runtime/omni-client.ts'
import { ThoughtTranslatorController } from '../src/theme/client/runtime/thought-translator.ts'
import { GhostSuggesterController } from '../src/theme/client/runtime/prompt-suggester.ts'
import { WallpaperController } from '../src/theme/client/runtime/wallpaper-controller.ts'

const NativeMutationObserver = globalThis.MutationObserver
const controllers: Array<{ destroy(): void }> = []
let owner: PrismDomObservation
let subscribe: ReturnType<typeof vi.fn<PrismDomSubscribe>>
let receivers: Array<ReturnType<typeof vi.fn<PrismDomReceiver>>>
let nativeObservers: Array<{ active: boolean; deliveries: number }>
let requests: string[]
let sessionId: string

beforeEach(() => {
  // Scheduling, cancellation and TTL wall time must share one clock. Faking only
  // setTimeout leaves jsdom clearing fake handles through the native clearTimeout.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.stubGlobal('Highlight', undefined)
  nativeObservers = []
  receivers = []
  requests = []
  sessionId = 'A'
  document.head.innerHTML = '<meta name="dsh-prism-api-token" content="fixture-token">'
  document.body.innerHTML = `
    <article data-assistant-markdown>Visit https://first.example/docs</article>
    <section data-variant="think"><div data-reasoning-content>Reasoning alpha</div></section>
    <div data-composer-root><textarea></textarea></div>
    <aside data-browser-hole="false"></aside>`
  vi.stubGlobal('MutationObserver', class extends NativeMutationObserver {
    active = false
    deliveries = 0
    constructor(receive: MutationCallback) {
      super((records, observer) => { this.deliveries++; receive(records, observer) })
      nativeObservers.push(this)
    }
    override observe(target: Node, options?: MutationObserverInit): void {
      super.observe(target, options)
      this.active = true
    }
    override disconnect(): void {
      super.disconnect()
      this.active = false
    }
  })
  owner = createPrismDomObserver(document)
  subscribe = vi.fn<PrismDomSubscribe>((interests, receive) => {
    const recipient = vi.fn(receive)
    receivers.push(recipient)
    return owner.subscribe(interests, recipient)
  })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    requests.push(path)
    if (path.includes('/thought/rpc')) return new Response(JSON.stringify({ ok: true, translatedText: 'Translated file:///repo/one.ts' }))
    if (path.includes('/suggester/rpc')) return new Response(JSON.stringify({ ok: true, suggestion: 'Verify this change' }))
    if (path.includes('/wallpaper/media')) return new Response('', { headers: { 'content-length': '9000000' } })
    throw new Error(`Unexpected controller request: ${path}`)
  })
})

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy()
  owner.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function start(enabled = true, ttlMinutes = 15) {
  const omni = new OmniController({
    enabled, linkTarget: 'builtin', localeCode: 'en', getWorkspaceRoot: () => '/repo', observeDom: subscribe,
  })
  const thought = new ThoughtTranslatorController({
    mode: enabled ? 'machine' : 'off', trigger: 'preload', view: 'immersive', localeCode: 'en',
    translateToolSummaries: false, translateTitles: false, observeDom: subscribe,
  })
  const suggester = new GhostSuggesterController({
    enabled, ttlMinutes, localeCode: 'en', getSessionId: () => sessionId, isStreaming: () => false, observeDom: subscribe,
  })
  const wallpaper = new WallpaperController({ enabled, mediaPath: '/repo/wallpaper.png', observeDom: subscribe })
  controllers.push(omni, thought, suggester, wallpaper)
  return { omni, thought, suggester, wallpaper }
}

const live = () => nativeObservers.filter(observer => observer.active).length
const deliveries = () => nativeObservers.reduce((total, observer) => total + observer.deliveries, 0)
const countRequests = (part: string) => requests.filter(path => path.includes(part)).length
const overlay = () => document.querySelector('[data-testid="prism-ghost-overlay"]')
async function checkpoint() { await Promise.resolve(); await Promise.resolve() }

describe('optional controllers sharing the owner DOM subscription', () => {
  it('allocates no subscriptions, native observers, timers or requests while disabled', async () => {
    start(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(subscribe).not.toHaveBeenCalled()
    expect(nativeObservers).toHaveLength(0)
    expect(requests).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(document.querySelector('.ag-omni-autolink, .ag-prism-thought-translated, #ag-prism-wallpaper-root')).toBeNull()
    expect(overlay()).toBeNull()
  })

  it('runs all four real controllers on one native observer and reaches quiet idle without rebuilding their DOM', async () => {
    start()
    expect(subscribe).toHaveBeenCalledTimes(4)
    expect(nativeObservers).toHaveLength(1)
    expect(live()).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    const link = document.querySelector('.ag-omni-autolink')
    const translation = document.querySelector('.ag-prism-thought-translated')
    const suggestion = overlay()
    const image = document.querySelector<HTMLImageElement>('#ag-prism-wallpaper-root img')
    expect(link?.textContent).toBe('https://first.example/docs')
    expect(translation?.textContent).toContain('Translated file:///repo/one.ts')
    expect(suggestion?.textContent).toContain('Verify this change')
    expect(image?.src).toContain('/prism-api/wallpaper/media?path=')
    expect(requests).toHaveLength(3)
    expect(vi.getTimerCount()).toBe(1) // One visible-offer expiry, no periodic work.
    const settled = deliveries()
    await vi.advanceTimersByTimeAsync(6000)
    expect(deliveries()).toBe(settled)
    expect(vi.getTimerCount()).toBe(1)
    expect(requests).toHaveLength(3)
    expect(document.querySelector('.ag-omni-autolink')).toBe(link)
    expect(document.querySelector('.ag-prism-thought-translated')).toBe(translation)
    expect(overlay()).toBe(suggestion)
    expect(document.querySelector('#ag-prism-wallpaper-root img')).toBe(image)
    expect(nativeObservers).toHaveLength(1)
    expect(live()).toBe(1)
  })

  it('owns one exact TTL deadline without polling or rearming for style changes and cache restoration', async () => {
    const nativeSetTimeout = window.setTimeout.bind(window)
    const scheduled: Array<{ at: number; delay: number; handle: number }> = []
    vi.spyOn(window, 'setTimeout').mockImplementation((handler, delay = 0, ...args) => {
      const handle = nativeSetTimeout(handler, delay, ...args)
      scheduled.push({ at: Date.now(), delay, handle })
      return handle
    })
    const f = start(true, 1)
    await vi.advanceTimersByTimeAsync(2000)
    const suggestion = overlay()
    const deadlines = scheduled.filter(timer => timer.delay === 60_000)
    expect(suggestion).not.toBeNull()
    expect(deadlines).toHaveLength(1)
    const expiresAt = deadlines[0]!.at + 60_000
    expect(vi.getTimerCount()).toBe(1)
    const calls = scheduled.length
    const settledRequests = [...requests]

    // The shared observer delivers style records to Ghost, but an unchanged
    // admitted context must retain the same DOM/deadline without scheduling.
    for (let index = 0; index < 5; index++) {
      document.querySelector('aside')!.style.opacity = String((index + 1) / 10)
      await vi.advanceTimersByTimeAsync(1000)
      expect(overlay()).toBe(suggestion)
      expect(vi.getTimerCount()).toBe(1)
      expect(scheduled).toHaveLength(calls)
      expect(requests).toEqual(settledRequests)
    }

    const input = document.querySelector('textarea')!
    input.value = 'Unsent draft'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(overlay()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()).not.toBeNull()
    // The overlay insertion legitimately queues one scan in each remaining peer.
    const restoredDeadline = scheduled.findLast(timer => timer.at > deadlines[0]!.at
      && timer.at + timer.delay === expiresAt)!
    expect(restoredDeadline).toBeDefined()
    await vi.advanceTimersByTimeAsync(2000)
    expect(vi.getTimerCount()).toBe(1)
    expect(restoredDeadline.at + restoredDeadline.delay).toBe(expiresAt)
    expect(requests).toEqual(settledRequests)

    await vi.advanceTimersByTimeAsync(expiresAt - Date.now() - 1)
    expect(overlay()).not.toBeNull()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(overlay()).toBeNull()
    // Peer controllers may scan once for the genuine removal; after settling,
    // every observer and timer stays quiet and no request restarts by itself.
    await vi.advanceTimersByTimeAsync(2000)
    const settled = deliveries()
    const expiryCalls = scheduled.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(deliveries()).toBe(settled)
    expect(scheduled).toHaveLength(expiryCalls)
    expect(requests).toEqual(settledRequests)
    expect(vi.getTimerCount()).toBe(0)
    for (const controller of Object.values(f)) controller.destroy()
    expect(live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps peers receiving genuine changes after one controller closes and releases the observer after final teardown', async () => {
    const f = start()
    await vi.advanceTimersByTimeAsync(2000)
    f.omni.configure({ enabled: false })
    expect(document.querySelector('.ag-omni-autolink')).toBeNull()
    expect(live()).toBe(1)
    sessionId = 'B'
    const hole = document.querySelector('aside')!
    hole.setAttribute('data-session-selected', 'B')
    hole.setAttribute('data-browser-hole', 'true')
    const thought = document.createElement('section')
    thought.setAttribute('data-variant', 'think')
    thought.innerHTML = '<div data-reasoning-content>Reasoning beta</div>'
    document.body.append(thought)
    await vi.advanceTimersByTimeAsync(2000)
    expect(thought.querySelector('.ag-prism-thought-translated')?.textContent).toContain('Translated')
    expect(countRequests('/thought/rpc')).toBe(2)
    expect(countRequests('/suggester/rpc')).toBe(2)
    expect(overlay()?.textContent).toContain('Verify this change')
    expect(document.documentElement.getAttribute('data-ag-prism-wallpaper-hole')).toBe('true')
    expect(nativeObservers).toHaveLength(1)
    expect(live()).toBe(1)
    f.thought.destroy()
    expect(live()).toBe(1)
    f.suggester.destroy()
    expect(vi.getTimerCount()).toBe(0)
    expect(live()).toBe(1)
    f.wallpaper.destroy()
    expect(live()).toBe(0)
    await vi.advanceTimersByTimeAsync(0)
    const settled = deliveries()
    document.body.append(document.createElement('div'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(deliveries()).toBe(settled)
    expect(vi.getTimerCount()).toBe(0)
    expect(document.querySelector('.ag-prism-thought-translated, #ag-prism-wallpaper-root')).toBeNull()
    expect(overlay()).toBeNull()
  })

  it('cancels the exact expiry handle on destroy and never revives it after the old deadline', async () => {
    const setTimeout = vi.spyOn(window, 'setTimeout')
    const clearTimeout = vi.spyOn(window, 'clearTimeout')
    const f = start(true, 1)
    await vi.advanceTimersByTimeAsync(2000)
    const index = setTimeout.mock.calls.findIndex(([, delay]) => delay === 60_000)
    expect(index).toBeGreaterThanOrEqual(0)
    const expiryHandle = setTimeout.mock.results[index]!.value
    expect(vi.getTimerCount()).toBe(1)
    f.suggester.destroy()
    expect(clearTimeout).toHaveBeenCalledWith(expiryHandle)
    expect(overlay()).toBeNull()
    // Unsubscribe drains the real overlay-removal record to live peers. Retire
    // those peer scans as well before asserting the shared owner's total is zero.
    for (const controller of Object.values(f)) controller.destroy()
    await checkpoint()
    expect(live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    const settledRequests = [...requests]
    const scheduled = setTimeout.mock.calls.length
    const settled = deliveries()
    document.querySelector('textarea')!.dispatchEvent(new Event('input', { bubbles: true }))
    document.body.append(document.createElement('div'))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(overlay()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    expect(setTimeout).toHaveBeenCalledTimes(scheduled)
    expect(requests).toEqual(settledRequests)
    expect(deliveries()).toBe(settled)
  })

  it('preserves each controller attribute filter when the native observer uses their union', async () => {
    start()
    await vi.advanceTimersByTimeAsync(2000)
    const clear = () => { for (const receive of receivers) receive.mockClear() }
    // A reasoning row becoming running also removes its stale translation before
    // paint. That genuine child-list mutation reaches peers independently of the
    // union's attribute filtering, which is the contract under test here.
    const counts = (attributeName?: string) => receivers.map(receive => receive.mock.calls.filter(([records]) => records.some(record =>
      record.type === 'attributes' && (attributeName === undefined || record.attributeName === attributeName))).length)
    clear()
    document.querySelector('textarea')!.setAttribute('disabled', '')
    await checkpoint()
    expect(counts()).toEqual([0, 0, 1, 0])
    clear()
    document.querySelector('[data-variant="think"]')!.setAttribute('data-state', 'running')
    await checkpoint()
    expect(counts()).toEqual([0, 1, 1, 0])
    expect(document.querySelector('.ag-prism-thought-translated')).toBeNull()
    clear()
    document.querySelector('aside')!.setAttribute('data-browser-hole', 'true')
    await checkpoint()
    // Wallpaper's response to the browser-hole signal may create a separate
    // body style update. Only the original attribute must remain wallpaper-only.
    expect(counts('data-browser-hole')).toEqual([0, 0, 0, 1])
    clear()
    document.querySelector('aside')!.setAttribute('style', 'opacity: .5')
    await checkpoint()
    expect(counts('style')).toEqual([0, 0, 1, 0]) // Ghost checks visibility changes.
    clear()
    document.querySelector('aside')!.setAttribute('aria-label', 'native host')
    await checkpoint()
    expect(counts()).toEqual([0, 0, 0, 0])
  })

  it('keeps the construction capability across configure, disable and re-enable without duplicate subscriptions', async () => {
    const f = start()
    await vi.advanceTimersByTimeAsync(2000)
    const replacement = vi.fn<PrismDomSubscribe>(() => { throw new Error('Construction capability was replaced') })
    f.omni.configure({ enabled: false, observeDom: replacement })
    f.thought.configure({ mode: 'off', observeDom: replacement })
    f.suggester.configure({ enabled: false, observeDom: replacement })
    f.wallpaper.configure({ enabled: false, observeDom: replacement })
    expect(live()).toBe(0)
    f.omni.configure({ enabled: true, observeDom: replacement })
    f.thought.configure({ mode: 'machine', observeDom: replacement })
    f.suggester.configure({ enabled: true, observeDom: replacement })
    f.wallpaper.configure({ enabled: true, observeDom: replacement })
    f.omni.configure({ enabled: true })
    f.thought.configure({ view: 'bilingual' })
    f.suggester.configure({ enabled: true })
    expect(replacement).not.toHaveBeenCalled()
    expect(subscribe).toHaveBeenCalledTimes(8)
    expect(nativeObservers).toHaveLength(2)
    expect(live()).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(document.querySelectorAll('.ag-omni-autolink')).toHaveLength(1)
    expect(document.querySelectorAll('.ag-prism-thought-translated')).toHaveLength(1)
    expect(document.querySelectorAll('[data-testid="prism-ghost-overlay"]')).toHaveLength(1)
    expect(document.querySelectorAll('#ag-prism-wallpaper-root')).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(1)
    const settledRequests = [...requests]
    await vi.advanceTimersByTimeAsync(6000)
    expect(requests).toEqual(settledRequests)
    expect(vi.getTimerCount()).toBe(1)
    for (const controller of Object.values(f)) controller.destroy()
    expect(live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})
