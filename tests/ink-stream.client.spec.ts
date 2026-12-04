// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  InkStreamController,
  MAX_FADE_RANGES,
  STREAM_BATCH_MS,
  STREAM_FADE_MS,
  STREAM_FADE_STEP_MS,
} from '../src/theme/client/runtime/ink-stream.ts'

describe('ui-prism 5-step CSS.highlights ink streaming', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
  })

  afterEach(() => {
    vi.useRealTimers()
    delete (globalThis as Record<string, unknown>).CSS
    delete (globalThis as Record<string, unknown>).Highlight
  })

  function installMockHighlights() {
    const store = new Map<string, { items: Set<Range>; add: (r: Range) => void; delete: (r: Range) => void }>()
    class MockHighlight {
      items = new Set<Range>()
      add(r: Range) { this.items.add(r) }
      delete(r: Range) { this.items.delete(r) }
    }
    ;(globalThis as Record<string, unknown>).Highlight = MockHighlight
    ;(globalThis as Record<string, unknown>).CSS = {
      highlights: {
        get: (n: string) => store.get(n),
        set: (n: string, hl: MockHighlight) => { store.set(n, hl) },
      },
    }
    return store
  }

  it('coalesces contiguous ranges within 64ms, caps at 48, steps 5 buckets, and retires at 300ms', () => {
    const store = installMockHighlights()
    const ctrl = new InkStreamController(document)

    const p = document.createElement('p')
    const tn = document.createTextNode('Hello streaming world!')
    p.appendChild(tn)
    document.body.appendChild(p)

    // Whitespace-only or empty range is skipped
    expect(ctrl.enqueueFadeRange(tn, 5, 6, 100)).toBe(false)
    expect(ctrl.enqueueFadeRange(tn, 5, 5, 100)).toBe(false)

    // Contiguous ranges coalesce within 64ms
    expect(ctrl.enqueueFadeRange(tn, 0, 5, 100)).toBe(true)
    expect(ctrl.enqueueFadeRange(tn, 5, 15, 120)).toBe(true)
    expect(ctrl.activeCount()).toBe(1)

    // External highlight registry replacement/deletion is reconciled on next getBuckets() call
    store.set('ag-stream-f0', new (globalThis as unknown as { Highlight: new () => { items: Set<Range>; add: (r: Range) => void; delete: (r: Range) => void } }).Highlight())
    store.delete('ag-stream-f1')
    const syncTn = document.createTextNode('SyncRegistry')
    p.appendChild(syncTn)
    expect(ctrl.enqueueFadeRange(syncTn, 0, 12, 130)).toBe(true)
    expect(store.has('ag-stream-f1')).toBe(true)

    // Non-contiguous or >64ms allocates separate ranges, capped at MAX_FADE_RANGES (48)
    for (let i = 0; i < MAX_FADE_RANGES + 5; i += 1) {
      const node = document.createTextNode(`chunk-${i}`)
      p.appendChild(node)
      expect(ctrl.enqueueFadeRange(node, 0, 5, 200 + i * 70)).toBe(true)
    }
    expect(ctrl.activeCount()).toBe(MAX_FADE_RANGES)
    expect(store.get('ag-stream-f0')?.items.size).toBeGreaterThan(0)

    // Step at +60ms moves range to bucket 1
    ctrl.stepFade(200 + (MAX_FADE_RANGES + 4) * 70 + STREAM_FADE_STEP_MS)
    // Retire everything well past 300ms
    ctrl.stepFade(200 + (MAX_FADE_RANGES + 4) * 70 + STREAM_FADE_MS + 100)
    expect(ctrl.activeCount()).toBe(0)

    ctrl.setEnabled(false)
    expect(ctrl.enqueueFadeRange(tn, 0, 5, 500)).toBe(false)
    ctrl.destroy()
  })

  it('observes streaming assistant markdown mutations and falls back to .ag-cs-stream-chunk when CSS.highlights is missing', async () => {
    const ctrl = new InkStreamController(document)
    const md = document.createElement('div')
    md.setAttribute('data-assistant-markdown', '')
    md.setAttribute('data-streaming', 'true')
    const p = document.createElement('p')
    const pre = document.createElement('pre')
    pre.textContent = 'code ignored'
    md.append(p, pre)
    document.body.appendChild(md)

    ctrl.attach(document.body)

    const tn = document.createTextNode('Alpha')
    p.appendChild(tn)
    await Promise.resolve()
    vi.advanceTimersByTime(STREAM_BATCH_MS + 5)
    expect(p.classList.contains('ag-cs-stream-chunk')).toBe(true)

    // characterData update on existing text node
    tn.data = 'Alpha Beta'
    await Promise.resolve()
    vi.advanceTimersByTime(STREAM_BATCH_MS + 5)

    // Pre block text is ignored
    const codeTn = document.createTextNode('more code')
    pre.appendChild(codeTn)
    await Promise.resolve()
    vi.advanceTimersByTime(STREAM_BATCH_MS + 5)
    expect(pre.classList.contains('ag-cs-stream-chunk')).toBe(false)

    // Also test with mock highlights + hidden document abort
    installMockHighlights()
    ctrl.setEnabled(true)
    const tn2 = document.createTextNode('Gamma')
    p.appendChild(tn2)
    await Promise.resolve()
    vi.advanceTimersByTime(STREAM_BATCH_MS + 5)
    expect(ctrl.activeCount()).toBeGreaterThanOrEqual(1)

    // Advance timers to exercise scheduled stepFade -> 300ms completion
    vi.advanceTimersByTime(STREAM_FADE_MS + 100)
    expect(ctrl.activeCount()).toBe(0)

    // Hidden document clears fade immediately
    const tn3 = document.createTextNode('Delta')
    p.appendChild(tn3)
    expect(ctrl.enqueueFadeRange(tn3, 0, 5, 1000)).toBe(true)
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    expect(ctrl.enqueueFadeRange(tn3, 0, 5, 1010)).toBe(false)
    ctrl.stepFade(1080)
    expect(ctrl.activeCount()).toBe(0)
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })

    ctrl.destroy()
    expect(ctrl.activeCount()).toBe(0)
  })

  it('handles missing DOM/RAF/CSS edges, range errors, coalesced fallback, and timer rescheduling', async () => {
    // Undefined document / destroyed / missing MutationObserver guards
    const headless = new InkStreamController(undefined)
    headless.attach()
    expect(headless.enqueueFadeRange(document.createTextNode('x'), 0, 1, 10)).toBe(false)
    headless.stepFade(20)
    headless.destroy()

    const origMO = globalThis.MutationObserver
    const origRAF = globalThis.requestAnimationFrame
    const origCAF = globalThis.cancelAnimationFrame
    ;(globalThis as Record<string, unknown>).MutationObserver = undefined
    const noMoCtrl = new InkStreamController(document)
    noMoCtrl.attach()
    noMoCtrl.destroy()
    globalThis.MutationObserver = origMO

    // Out-of-bounds offset, setEnd throwing during coalesce, createRange error, stale CSS.highlights bucket
    const store = installMockHighlights()
    class StaleHl {
      items = new Set<Range>()
      add() { throw new Error('range add failed') }
      delete() { throw new Error('range delete failed') }
    }
    store.set('ag-stream-f2', new StaleHl())

    const ctrl = new InkStreamController(document)
    const md = document.createElement('div')
    md.setAttribute('data-assistant-markdown', '')
    md.setAttribute('data-streaming', 'true')
    const p = document.createElement('p')
    const tn = document.createTextNode('StreamTextValue')
    p.appendChild(tn)
    md.appendChild(p)
    document.body.appendChild(md)

    expect(ctrl.enqueueFadeRange(tn, 0, 999, 100)).toBe(false)

    // Without requestAnimationFrame -> falls back to setTimeout scheduling & delayed stepFade
    ;(globalThis as Record<string, unknown>).requestAnimationFrame = undefined
    ;(globalThis as Record<string, unknown>).cancelAnimationFrame = undefined
    expect(ctrl.enqueueFadeRange(tn, 0, 4, 1000)).toBe(true)
    // Early stepFade triggers useTimer=true branch when delay > 18ms (and duplicate stepFade hits timer-already-set guard)
    ctrl.stepFade(1010)
    ctrl.stepFade(1012)
    vi.advanceTimersByTime(65)
    // Advance past 120ms so range tries bucket 2 (StaleHl throws and gets dropped)
    ctrl.stepFade(1130)

    // Let setTimeout requestStepFrame fire naturally
    const tnTimeout = document.createTextNode('TimeoutStep')
    p.appendChild(tnTimeout)
    expect(ctrl.enqueueFadeRange(tnTimeout, 0, 6, 1500)).toBe(true)
    vi.advanceTimersByTime(STREAM_FADE_STEP_MS + 10)

    // Coalesce error fallback & createRange failure fallback
    const origCreateRange = document.createRange.bind(document)
    const tn2 = document.createTextNode('AnotherToken')
    p.appendChild(tn2)
    expect(ctrl.enqueueFadeRange(tn2, 0, 4, 2000)).toBe(true)
    tn2.data = 'X' // forces setEnd(4, 8) inside coalesce to throw and fall through
    expect(ctrl.enqueueFadeRange(tn2, 4, 8, 2010)).toBe(false)
    const tnErr = document.createTextNode('RangeErrorTest')
    p.appendChild(tnErr)
    document.createRange = () => { throw new Error('range broken') }
    expect(ctrl.enqueueFadeRange(tnErr, 0, 6, 2015)).toBe(false)
    document.createRange = origCreateRange

    // Element mutation batching with disconnected nodes, non-streaming containers, and connected Comment node
    ctrl.attach(document.body)
    const outside = document.createElement('div')
    outside.textContent = 'outside'
    document.body.appendChild(outside)
    const elemInside = document.createElement('span')
    elemInside.textContent = 'ElemStream'
    const innerCode = document.createElement('code')
    innerCode.textContent = 'skip'
    elemInside.appendChild(innerCode)
    const liveComment = document.createComment('c')
    md.append(elemInside, liveComment)
    const detached = document.createTextNode('detached')
    ctrl.processNodes([detached, liveComment])
    await Promise.resolve()
    vi.advanceTimersByTime(STREAM_BATCH_MS + 10)

    // Hidden document during scheduleStep clears fade
    expect(ctrl.enqueueFadeRange(document.createTextNode('Visible'), 0, 3, 3000)).toBe(true)
    const liveTn = document.createTextNode('Live')
    p.appendChild(liveTn)
    expect(ctrl.enqueueFadeRange(liveTn, 0, 4, 3000)).toBe(true)
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    ctrl.stepFade(3100)
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })

    // Hidden flip while scheduleStep delay>18ms timer is pending aborts inside timer callback
    const tnAsyncHidden = document.createTextNode('AsyncHidden')
    p.appendChild(tnAsyncHidden)
    expect(ctrl.enqueueFadeRange(tnAsyncHidden, 0, 6, 3500)).toBe(true)
    ctrl.stepFade(3510)
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    vi.advanceTimersByTime(65)
    expect(ctrl.activeCount()).toBe(0)
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })

    // Pending batchTimer and active RAF are cancelled cleanly by destroy()
    globalThis.requestAnimationFrame = origRAF
    globalThis.cancelAnimationFrame = origCAF
    const rafCtrl = new InkStreamController(document)
    rafCtrl.attach(document.body)
    const tnRaf = document.createTextNode('PendingRafAndBatch')
    p.appendChild(tnRaf)
    await Promise.resolve()
    expect(rafCtrl.enqueueFadeRange(tnRaf, 0, 7, 3600)).toBe(true)
    rafCtrl.destroy()

    ctrl.destroy()
    ctrl.processNodes([liveTn])
    expect(ctrl.enqueueFadeRange(liveTn, 0, 4, 4000)).toBe(false)
  })
})
