// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeAdaptation, type NativeDraftContext } from '../src/theme/client/runtime/native-adaptation.ts'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'
import { create as performance } from '../src/theme/client/deferred/adaptation-performance.ts'

let runtime: NativeAdaptation | undefined
const observers: TestIntersectionObserver[] = []
class TestIntersectionObserver {
  nodes = new Set<Element>()
  constructor(private receive: IntersectionObserverCallback) { observers.push(this) }
  observe(node: Element) { this.nodes.add(node) }
  unobserve(node: Element) { this.nodes.delete(node) }
  disconnect() { this.nodes.clear() }
  outside(node: Element) { this.receive([{ target: node, isIntersecting: false } as IntersectionObserverEntry], this as unknown as IntersectionObserver) }
}
function setup() {
  vi.useFakeTimers()
  vi.stubGlobal('IntersectionObserver', TestIntersectionObserver)
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  document.body.innerHTML = '<main data-conversation-content><div data-chat-flow><div data-chat-flow-kind="user">Hello</div><div data-chat-flow-kind="assistant">History</div><div data-chat-flow-kind="user">Latest</div></div></main><div data-composer-card><div contenteditable="true" data-composer-input></div></div>'
  const state: NativeDraftContext = { sessionId: 'native-test', running: false, input: { draft: '', phase: 'plain', attachmentIds: [], occurrences: [] }, inputActions: { setDraft: vi.fn(), submit: vi.fn() } }
  const settings = normalizePrismSettings({ hostPerf: 'on' })
  runtime = new NativeAdaptation({ doc: document, win: window, read: () => state, restart: vi.fn(), settings, locale: 'en', factories: { performance } })
  return { state, settings, io: observers.at(-1)!, flow: document.querySelector('[data-chat-flow]')! }
}
afterEach(() => {
  runtime?.destroy(); runtime = undefined
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); observers.length = 0
  document.body.innerHTML = ''
  for (const attr of ['data-ag-cs-stream-active', 'data-ag-cs-perf-mode']) document.documentElement.removeAttribute(attr)
})

describe('native host-performance observation', () => {
  it('observes late animations and class changes without manual rescans or an upstream global bus', async () => {
    const { io, flow } = setup()
    const node = document.createElement('span'); flow.append(node)
    await vi.advanceTimersByTimeAsync(100)
    expect(io.nodes.has(node)).toBe(false)
    node.className = 'animate-pulse'
    await vi.advanceTimersByTimeAsync(100)
    expect(io.nodes.has(node)).toBe(true)
    io.outside(node)
    expect(node.getAttribute('data-ag-hp-offscreen')).toBe('1')
    node.className = 'settled'
    await vi.advanceTimersByTimeAsync(100)
    expect(io.nodes.has(node)).toBe(false)
    expect(node.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    node.setAttribute('data-icon-spin', '')
    await vi.advanceTimersByTimeAsync(100)
    expect(io.nodes.has(node)).toBe(true)
    node.remove()
    await vi.advanceTimersByTimeAsync(100)
    expect(io.nodes.has(node)).toBe(false)
  })

  it('reconciles running-indicator ancestors and clears marks as the native session state changes', async () => {
    const { io } = setup()
    const row = document.createElement('div'); row.innerHTML = '<span data-prism-session-ring></span>'; document.body.append(row)
    await vi.advanceTimersByTimeAsync(100)
    const ring = row.firstElementChild!
    io.outside(ring)
    expect(ring.getAttribute('data-ag-hp-offscreen')).toBe('1')
    row.setAttribute('data-prism-session-running', '')
    await vi.advanceTimersByTimeAsync(100)
    expect(ring.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    row.removeAttribute('data-prism-session-running')
    await vi.advanceTimersByTimeAsync(100)
    expect(ring.getAttribute('data-ag-hp-offscreen')).toBe('1')
  })

  it('uses native running facts even with optical choreography off, keeping the newest turns live', async () => {
    const { state, settings, io, flow } = setup()
    runtime!.configure({ ...settings, motionLevel: 'off' }, 'en')
    state.running = true; runtime!.refresh()
    await vi.advanceTimersByTimeAsync(100)
    expect(document.documentElement.getAttribute('data-ag-hp-streaming')).toBe('1')
    expect(flow.firstElementChild!.getAttribute('data-ag-hp-hist')).toBe('1')
    const latest = document.createElement('div'); latest.setAttribute('data-chat-flow-kind', 'assistant'); latest.innerHTML = '<span class="animate-pulse"></span>'; flow.append(latest)
    await vi.advanceTimersByTimeAsync(100)
    const pulse = latest.firstElementChild!
    expect(io.nodes.has(pulse)).toBe(true)
    io.outside(pulse)
    expect(pulse.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    document.documentElement.setAttribute('data-ag-cs-stream-active', '1')
    state.running = false; runtime!.refresh()
    await vi.advanceTimersByTimeAsync(100)
    expect(document.querySelector('[data-ag-hp-hist]')).toBeNull()
    expect(pulse.getAttribute('data-ag-hp-offscreen')).toBe('1')
  })

  it('applies and restores decoding hints to late native images through the shared observer', async () => {
    setup()
    const image = document.createElement('img'); image.src = 'http://127.0.0.1/synthetic.png'; image.setAttribute('decoding', 'sync')
    Object.defineProperties(image, { complete: { value: true }, naturalWidth: { value: 900 }, naturalHeight: { value: 700 } })
    document.querySelector('[data-conversation-content]')!.append(image)
    await vi.advanceTimersByTimeAsync(100)
    expect(image.getAttribute('decoding')).toBe('async')
    image.setAttribute('srcset', 'http://127.0.0.1/responsive.png 2x')
    await vi.advanceTimersByTimeAsync(100)
    expect(image.getAttribute('decoding')).toBe('sync')
    expect(image.src).toBe('http://127.0.0.1/synthetic.png')
  })

  it('does not scan conversation or document selectors for text streaming and composer edits', async () => {
    const { flow } = setup()
    await vi.advanceTimersByTimeAsync(100)
    const docScan = vi.spyOn(document, 'querySelectorAll'), elementScan = vi.spyOn(Element.prototype, 'querySelectorAll')
    const editor = document.querySelector('[data-composer-input]')!
    for (let i = 0; i < 80; i++) {
      flow.firstElementChild!.textContent = `stream ${i}`
      editor.innerHTML = `<p>draft ${i}</p>`
      await vi.advanceTimersByTimeAsync(5)
    }
    await vi.advanceTimersByTimeAsync(100)
    expect(docScan).not.toHaveBeenCalled()
    expect(elementScan).not.toHaveBeenCalled()
  })

  it('cancels pending batches on disable and can restart without retaining disconnected nodes', async () => {
    const { settings, io, flow } = setup()
    const pulse = document.createElement('span'); pulse.className = 'animate-pulse'; flow.append(pulse)
    await vi.advanceTimersByTimeAsync(1)
    runtime!.configure({ ...settings, hostPerf: 'off' }, 'en')
    const scan = vi.spyOn(document, 'querySelectorAll')
    await vi.advanceTimersByTimeAsync(200)
    expect(io.nodes.size).toBe(0)
    expect(scan).not.toHaveBeenCalled()
    expect(document.getElementById('ag-prism-host-perf-css')).toBeNull()
    runtime!.configure(settings, 'en')
    expect(observers.at(-1)!.nodes.has(pulse)).toBe(true)
    pulse.remove()
    await vi.advanceTimersByTimeAsync(100)
    expect(observers.at(-1)!.nodes.has(pulse)).toBe(false)
  })

  it('releases containment if a collapsed control gains code content after mounting', async () => {
    const { io } = setup()
    const fold = document.createElement('section'); fold.setAttribute('aria-expanded', 'false'); document.body.append(fold)
    await vi.advanceTimersByTimeAsync(100)
    io.outside(fold)
    expect(fold.getAttribute('data-ag-hp-offscreen')).toBe('1')
    fold.innerHTML = '<div></div>'
    await vi.advanceTimersByTimeAsync(100)
    fold.firstElementChild!.innerHTML = '<pre>Preserve full code layout</pre>'
    await vi.advanceTimersByTimeAsync(100)
    expect(fold.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    expect(io.nodes.has(fold)).toBe(false)
  })

  it('pauses performance animations for occlusion and hidden state, independently of focus', async () => {
    const { settings } = setup()
    window.dispatchEvent(new Event('blur'))
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
    runtime!.configure({ ...settings, performanceMode: 'performance' }, 'en')
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
    document.documentElement.setAttribute('data-prism-motion-occluded', '1')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    expect(document.documentElement.getAttribute('data-ag-hp-blur')).toBe('1')
    window.dispatchEvent(new Event('focus'))
    expect(document.documentElement.getAttribute('data-ag-hp-blur')).toBe('1')
    document.documentElement.removeAttribute('data-prism-motion-occluded')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(document.documentElement.getAttribute('data-ag-hp-blur')).toBe('1')
    runtime!.configure(settings, 'en')
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
    runtime!.configure({ ...settings, performanceMode: 'performance' }, 'en')
    runtime!.configure({ ...settings, hostPerf: 'off' }, 'en')
    window.dispatchEvent(new Event('blur'))
    expect(document.documentElement.hasAttribute('data-ag-hp-blur')).toBe(false)
  })
})
