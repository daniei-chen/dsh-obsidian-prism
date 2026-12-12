/** Standalone about:blank Chromium only. No Host, application build or GPU fault. */
import { readFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'

const source = readFileSync(new URL('../src/theme/client/runtime/upstream-ripple-worker.cjs', import.meta.url), 'utf8')
let browser: Browser, page: Page
beforeAll(async () => { browser = await chromium.launch({ headless: true }) })
beforeEach(async () => { page = await browser.newPage() })
afterEach(async () => { await page?.close() })
afterAll(async () => { await browser?.close() })

it('distinguishes a Worker IDL event handler from an ordinary expando using real event dispatch', async () => {
  const result = await page.evaluate(() => {
    const url = URL.createObjectURL(new Blob(['self.onmessage=()=>{}'], { type: 'application/javascript' }))
    const worker = new Worker(url)
    try {
      const hasIDL = 'onmessageerror' in worker
      let propertyCalls = 0, listenerCalls = 0
      const property = () => propertyCalls++
      const listener = () => listenerCalls++
      worker.onmessageerror = property
      worker.addEventListener('messageerror', listener)
      worker.dispatchEvent(new MessageEvent('messageerror'))
      const dispatched = { propertyCalls, listenerCalls }
      worker.removeEventListener('messageerror', listener)
      worker.onmessageerror = null
      worker.dispatchEvent(new MessageEvent('messageerror'))
      return { location: location.href, hasIDL, expando: !hasIDL && Object.hasOwn(worker, 'onmessageerror'),
        dispatched, afterRemoval: { propertyCalls, listenerCalls } }
    } finally { worker.terminate(); URL.revokeObjectURL(url) }
  })
  expect(result.location).toBe('about:blank')
  // Future browsers may add the missing IDL. addEventListener works in either case.
  expect(result.dispatched).toEqual({ propertyCalls: result.hasIDL ? 1 : 0, listenerCalls: 1 })
  expect(result.afterRemoval).toEqual(result.dispatched)
})

it.each(['probe', 'glow', 'field', 'dispose', 'cancel'] as const)('handles %s messageerror through the product factory on a real Chromium Worker', async mode => {
  const result = await page.evaluate(async ({ source, mode }) => {
    const module = { exports: undefined as any }
    new Function('module', source)(module)
    const workers: TrackedWorker[] = [], created = new Set<string>(), revoked = new Set<string>()
    const fallbackReasons: string[] = []
    let observedEvents = 0, fallbackDisposals = 0
    // Only the Worker protocol is controlled: no shader/GL work is needed to test
    // the browser's real Worker/EventTarget and the exact product channel code.
    const fixtureSource = "self.onmessage=({data})=>{if(data.type==='probe')self.postMessage({type:'probe',ok:true});else if(data.type==='init')self.postMessage({type:'ready'})}"
    class TrackedWorker extends Worker {
      errorListeners = new Set<EventListenerOrEventListenerObject>()
      terminations = 0
      constructor(url: string) {
        super(url)
        workers.push(this)
        // Observer bypasses our bookkeeping so only product subscriptions count.
        Worker.prototype.addEventListener.call(this, 'messageerror', () => observedEvents++)
      }
      addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
        if (type === 'messageerror' && listener) this.errorListeners.add(listener)
        super.addEventListener(type, listener, options)
      }
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
        if (type === 'messageerror' && listener) this.errorListeners.delete(listener)
        super.removeEventListener(type, listener, options)
      }
      terminate() { this.terminations++; super.terminate() }
    }
    const owner = module.exports({ Worker: TrackedWorker, Blob, OffscreenCanvas, URL: {
      createObjectURL() {
        const url = URL.createObjectURL(new Blob([fixtureSource], { type: 'application/javascript' }))
        created.add(url); return url
      },
      revokeObjectURL(url: string) { revoked.add(url); URL.revokeObjectURL(url) },
    } })
    let canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    document.body.append(canvas)
    const oldCanvas = canvas
    const core = {
      WORKER_SHADERS: { glowVs: 'fixture', glowFs: 'fixture', fieldVs: 'fixture', fieldFs: 'fixture' },
      RIPPLE: { cellWidth: 7, cellHeight: 15 }, GLYPHS: '.',
      mountBrandHorizonGlow: (_cv: HTMLCanvasElement, opts: any) => opts.externalRenderer,
      createGlyphField: (_cv: HTMLCanvasElement, _cols: number, _rows: number, _waves: unknown, opts: any) => opts.externalRenderer,
    }
    const onFallbackDone = (reason: string) => {
      fallbackReasons.push(reason)
      canvas = document.createElement('canvas'); canvas.width = canvas.height = 16
      oldCanvas.replaceWith(canvas)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = 'rgb(10, 20, 30)'; ctx.fillRect(0, 0, 16, 16)
      let disposed = false
      return { mode: 'controlled-2d', dispose() { if (disposed) return; disposed = true; fallbackDisposals++; canvas.remove() } }
    }
    const snapshot = () => ({ active: owner.getActiveWorkerCount(), totalFallbacks: owner.getStats().totalFallbacks,
      listeners: workers.map(w => w.errorListeners.size), terminations: workers.map(w => w.terminations),
      created: created.size, revoked: revoked.size, reasons: [...fallbackReasons] })
    let probeResult: any, session: any, fallback: any, bindingBefore = 0
    try {
      const probe = owner.probeWorkerWebGL2({ timeoutMs: 5000 })
      if (mode === 'probe' || mode === 'cancel') {
        bindingBefore = workers[0].errorListeners.size
        if (mode === 'cancel') owner.disposeAll()
        workers[0].dispatchEvent(new MessageEvent('messageerror'))
        probeResult = await probe
      } else {
        probeResult = await probe
        const cfg = { getCanvas: () => canvas, rippleCore: core, cols: 2, rows: 2, initTimeoutMs: 5000,
          onFallbackDone: (reason: string) => (fallback = onFallbackDone(reason)) }
        session = mode === 'field' ? owner.mountManagedField(cfg) : owner.mountManagedGlow(cfg)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Controlled Worker ready timed out')), 5000)
          workers[1].addEventListener('message', event => {
            if ((event as MessageEvent).data.type === 'ready') { clearTimeout(timer); resolve() }
          }, { once: true })
        })
        bindingBefore = workers[1].errorListeners.size
        if (mode === 'dispose') session.dispose()
        workers[1].dispatchEvent(new MessageEvent('messageerror'))
      }
      const first = snapshot()
      const failedWorker = workers.at(-1)!
      failedWorker.dispatchEvent(new MessageEvent('messageerror'))
      const duplicate = snapshot()
      const pixels = canvas !== oldCanvas ? [...canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data] : null
      const fallbackConnected = canvas !== oldCanvas && canvas.isConnected
      fallback?.dispose()
      session?.dispose()
      owner.disposeAll()
      return { location: location.href, bindingBefore, probeResult, first, duplicate, observedEvents, pixels, fallbackConnected,
        oldCanvasConnected: oldCanvas.isConnected, fallbackDisposals, fallbackConnectedAfterDispose: canvas.isConnected,
        final: snapshot() }
    } finally {
      owner.disposeAll(); fallback?.dispose(); canvas.remove(); oldCanvas.remove()
      for (const worker of workers) if (!worker.terminations) worker.terminate()
      for (const url of created) if (!revoked.has(url)) URL.revokeObjectURL(url)
    }
  }, { source, mode })
  expect(result.location).toBe('about:blank')
  expect(result.bindingBefore).toBe(1)
  expect(result.observedEvents).toBe(2)
  expect(result.duplicate).toEqual(result.first)
  expect(result.first.active).toBe(0)
  expect(result.first.listeners.every(count => count === 0)).toBe(true)
  expect(result.first.terminations.every(count => count === 1)).toBe(true)
  expect(result.first.revoked).toBe(result.first.created)
  if (mode === 'probe') {
    expect(result.probeResult).toMatchObject({ ok: false, reason: 'worker-messageerror', retryable: false })
    expect(result.first.totalFallbacks).toBe(1)
  } else if (mode === 'cancel') {
    expect(result.probeResult).toMatchObject({ ok: false, reason: 'cancelled' })
    expect(result.first.totalFallbacks).toBe(0)
  } else if (mode === 'dispose') {
    expect(result.first.reasons).toEqual([])
    expect(result.first.totalFallbacks).toBe(0)
  } else {
    expect(result.first.reasons).toEqual(['worker-messageerror'])
    expect(result.first.totalFallbacks).toBe(1)
    expect(result.oldCanvasConnected).toBe(false)
    expect(result.fallbackConnected).toBe(true)
    expect(result.pixels).toEqual([10, 20, 30, 255])
    expect(result.fallbackDisposals).toBe(1)
    expect(result.fallbackConnectedAfterDispose).toBe(false)
  }
  expect(result.final).toEqual(result.first)
})
