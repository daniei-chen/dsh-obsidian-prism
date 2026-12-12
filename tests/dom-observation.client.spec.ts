// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createPrismDomObserver,
  readPrismResizeBox,
  type PrismDomInterest,
  type PrismDomObservation,
  type PrismDomObserverFactory,
} from '../src/theme/client/runtime/dom-observation.ts'

const owners: PrismDomObservation[] = []

describe('beta.10 resize entry compatibility', () => {
  it('prefers finite border/content sizes and preserves the native entry without measuring DOM', () => {
    const entry = { borderBoxSize: [{ inlineSize: 420, blockSize: 80 }],
      contentBoxSize: [{ inlineSize: 400, blockSize: 60 }], contentRect: { width: 390, height: 50 } } as ResizeObserverEntry
    expect(readPrismResizeBox(entry)).toEqual({ width: 420, height: 80, source: 'borderBoxSize', entry })
    entry.borderBoxSize = [{ inlineSize: NaN, blockSize: 80 }]
    expect(readPrismResizeBox(entry)).toMatchObject({ width: 400, height: 60, source: 'contentBoxSize' })
    const legacy = { contentBoxSize: { inlineSize: 0, blockSize: 0 } } as unknown as ResizeObserverEntry
    expect(readPrismResizeBox(legacy)).toMatchObject({ width: 0, height: 0 })
    expect(readPrismResizeBox({ contentRect: entry.contentRect } as ResizeObserverEntry)).toMatchObject({ source: 'contentRect', width: 390 })
    expect(readPrismResizeBox({ contentRect: { width: Infinity, height: 5 } } as ResizeObserverEntry)).toBeUndefined()
    expect(readPrismResizeBox(undefined)).toBeUndefined()
  })
})

function instrument() {
  const instances: Array<{
    native: MutationObserver
    observed: Map<Node, MutationObserverInit>
    receive: (records: MutationRecord[]) => void
    callbacks: number
  }> = []
  const create = vi.fn<PrismDomObserverFactory>((receive) => {
    const instance = {
      native: new MutationObserver((records) => { instance.callbacks++; receive(records) }),
      observed: new Map<Node, MutationObserverInit>(),
      receive,
      callbacks: 0,
    }
    instances.push(instance)
    return {
      observe(target, options) {
        instance.native.observe(target, options)
        const copy = { ...options }
        if (options?.attributeFilter !== undefined) copy.attributeFilter = [...options.attributeFilter]
        instance.observed.set(target, copy)
      },
      disconnect() { instance.native.disconnect(); instance.observed.clear() },
      takeRecords: () => instance.native.takeRecords(),
    }
  })
  const open = (doc = document) => {
    const owner = createPrismDomObserver(doc, create)
    owners.push(owner)
    return owner
  }
  return { create, instances, open, live: () => instances.filter(instance => instance.observed.size > 0).length }
}

const interest = (target: Node, options: PrismDomInterest['options']): PrismDomInterest => ({ target, options })
const recordSpy = () => vi.fn<(records: readonly MutationRecord[]) => void>()
const names = (records: readonly MutationRecord[]) => records.map(record => record.attributeName ?? record.type)
async function checkpoint() { await Promise.resolve(); await Promise.resolve() }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
  document.body.innerHTML = '<main><span>original text</span></main>'
  for (const element of [document.body, document.documentElement]) {
    for (const attr of [...element.attributes]) if (attr.name.startsWith('data-probe-')) element.removeAttribute(attr.name)
  }
})

afterEach(() => {
  for (const owner of owners.splice(0)) owner.dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('owner-scoped shared native DOM observation', () => {
  it('drains captured records, preserves root attributes on discard and replays through native filters', async () => {
    const f = instrument(), owner = f.open()
    const receive = recordSpy(), html = document.documentElement, main = document.querySelector('main')!
    owner.subscribe([interest(html, { attributes: true, childList: true, subtree: true })], receive)
    main.setAttribute('data-probe-one', '1')
    const drained = owner.drainMutations()
    expect(drained).toHaveLength(1)
    expect(receive.mock.calls[0]?.[0]).toEqual(drained)
    owner.replayRecords(drained)
    expect(receive).toHaveBeenCalledTimes(2)
    main.append(document.createElement('section'))
    html.setAttribute('data-probe-mode', 'on')
    const discarded = owner.discardMutations()
    expect(discarded).toHaveLength(2)
    expect(receive.mock.calls[2]?.[0].map(record => record.target)).toEqual([html])
    owner.dispose()
    owner.replayRecords(drained)
    expect(owner.drainMutations()).toEqual([])
    await checkpoint()
    expect(receive).toHaveBeenCalledTimes(3)
  })

  it('prunes detached size and scoped visibility targets without delivering stale queued entries', async () => {
    const resized: Array<(entries: ResizeObserverEntry[]) => void> = []
    const intersected: Array<(entries: IntersectionObserverEntry[]) => void> = []
    const unobserve = vi.fn(), disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      observe() {} unobserve = unobserve; disconnect = disconnect
      constructor(receive: (entries: ResizeObserverEntry[]) => void) { resized.push(receive) }
    })
    vi.stubGlobal('IntersectionObserver', class {
      observe() {} unobserve = unobserve; disconnect = disconnect
      constructor(receive: (entries: IntersectionObserverEntry[]) => void) { intersected.push(receive) }
    })
    try {
      const owner = instrument().open(), main = document.querySelector('main')!, span = main.firstElementChild!
      const size = vi.fn(), visibility = vi.fn(), late = vi.fn()
      const offSize = owner.observeSize!(span, size)
      const offVisibility = owner.observeVisibility!(span, visibility, { root: main })
      const entry = { target: span } as ResizeObserverEntry
      resized[0]!([entry]); intersected[0]!([{ target: span, isIntersecting: true } as IntersectionObserverEntry])
      expect(owner.getSize(span)).toBe(entry)
      owner.observeSize!(span, late)
      main.remove()
      expect(owner.pruneDetached()).toBe(2)
      expect(owner.getSize(span)).toBeUndefined()
      resized[0]!([entry]); intersected[0]!([{ target: span, isIntersecting: true } as IntersectionObserverEntry])
      await checkpoint()
      expect(size).toHaveBeenCalledOnce(); expect(visibility).toHaveBeenCalledOnce(); expect(late).not.toHaveBeenCalled()
      offSize(); offVisibility()
      expect(owner.pruneDetached()).toBe(0)
      expect(unobserve).toHaveBeenCalledWith(span)
      expect(disconnect).toHaveBeenCalledTimes(2)
    } finally { vi.unstubAllGlobals() }
  })
  it('runs keyed layout reads before writes, admits read-produced writes, and cancels retired frames', () => {
    const pending = new Map<number, FrameRequestCallback>()
    let id = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(run => { pending.set(++id, run); return id })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(frame => { pending.delete(frame) })
    const owner = instrument().open()
    const calls: string[] = []
    const cancelOld = owner.measure('one', () => calls.push('replaced'))
    owner.measure('one', () => {
      calls.push('read 1')
      owner.mutate('later', () => {
        calls.push('write from read')
        owner.measure('next', () => calls.push('next frame'))
      })
    })
    cancelOld()
    owner.measure('two', () => calls.push('read 2'))
    owner.mutate('first', () => calls.push('write 1'))
    owner.mutate('cancelled', () => calls.push('cancelled'))()
    expect(pending.size).toBe(1)
    const [frame, flush] = [...pending][0]!
    pending.delete(frame); flush(16)
    expect(calls).toEqual(['read 1', 'read 2', 'write 1', 'write from read'])
    expect(pending.size).toBe(1)
    owner.dispose()
    expect(pending.size).toBe(0)
    owner.mutate('after disposal', () => calls.push('after disposal'))
    expect(pending.size).toBe(0)
  })

  it('extends the upstream 200ms scroll window and combines it with native streaming and explicit busy state', () => {
    let now = 0, streaming = false
    vi.spyOn(window.performance, 'now').mockImplementation(() => now)
    const remove = vi.spyOn(window, 'removeEventListener')
    const owner = createPrismDomObserver(document, undefined, { isStreaming: () => streaming })
    owners.push(owner)
    const root = document.querySelector('main')!
    const html = document.documentElement
    try {
      expect(owner.isBusy()).toBe(false)
      root.dispatchEvent(new Event('wheel', { bubbles: true }))
      now = 150
      root.dispatchEvent(new Event('scroll'))
      now = 349
      expect(owner.isBusy()).toBe(true)
      now = 350
      expect(owner.isBusy()).toBe(false)
      streaming = true
      expect(owner.isBusy()).toBe(true)
      streaming = false
      html.setAttribute('data-ag-perf-busy', '1')
      expect(owner.isBusy()).toBe(true)
      owner.dispose()
      expect(owner.isBusy()).toBe(false)
      expect(remove).toHaveBeenCalledWith('wheel', expect.any(Function), true)
      expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function), true)
      expect(html.getAttribute('data-ag-perf-busy')).toBe('1')
    } finally { html.removeAttribute('data-ag-perf-busy') }
  })

  it('supports an explicit monotonic busy lease and ignores invalid or late extensions', () => {
    let now = 10
    vi.spyOn(window.performance, 'now').mockImplementation(() => now)
    const owner = createPrismDomObserver(document)
    owners.push(owner)
    expect(owner.isBusy()).toBe(false)
    owner.bumpBusy(80)
    expect(owner.isBusy()).toBe(true)
    now = 70
    owner.bumpBusy(10)
    now = 89
    expect(owner.isBusy()).toBe(true)
    now = 90
    expect(owner.isBusy()).toBe(false)
    owner.bumpBusy(0)
    expect(owner.isBusy()).toBe(true)
    owner.dispose()
    now = 500
    owner.bumpBusy(500)
    expect(owner.isBusy()).toBe(false)
  })

  it('batches low-priority records during streaming while preserving immediate editor and route delivery', async () => {
    let now = 0, streaming = false
    vi.spyOn(window.performance, 'now').mockImplementation(() => now)
    const html = document.documentElement
    html.setAttribute('data-ag-cs-perf-mode', 'performance')
    const owner = createPrismDomObserver(document, undefined, { isStreaming: () => streaming })
    owners.push(owner)
    const editor = document.createElement('div')
    editor.setAttribute('data-lexical-editor', 'true')
    document.body.append(editor)
    const interests = [interest(document.body, { childList: true, subtree: true })]
    const immediate = recordSpy(), low = recordSpy()
    owner.subscribe(interests, immediate)
    const subscription = owner.subscribe(interests, low, { throttleMs: 60, ignoreEditorChildList: true })
    try {
      const main = document.querySelector('main')!
      main.append(document.createElement('p'))
      await checkpoint()
      expect(low).toHaveBeenCalledOnce()
      streaming = true
      now = 16
      editor.append(document.createElement('span'))
      const control = document.createElement('button')
      editor.append(control)
      main.append(document.createElement('section'))
      await checkpoint()
      expect(immediate.mock.calls[1]?.[0]).toHaveLength(3)
      expect(low).toHaveBeenCalledOnce()
      now = 199
      await vi.advanceTimersByTimeAsync(183)
      expect(low).toHaveBeenCalledOnce()
      now = 200
      await vi.advanceTimersByTimeAsync(1)
      expect(low.mock.calls[1]?.[0].map(record => record.target)).toEqual([editor, main])
      editor.removeChild(control)
      await checkpoint()
      subscription.unsubscribe()
      await vi.runAllTimersAsync()
      expect(low).toHaveBeenCalledTimes(2)
    } finally { html.removeAttribute('data-ag-cs-perf-mode') }
  })

  it('shares size observation and drops callbacks from a retired observer', async () => {
    const observers: FakeResize[] = []
    class FakeResize {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
      constructor(readonly receive: (entries: ResizeObserverEntry[]) => void) { observers.push(this) }
    }
    vi.stubGlobal('ResizeObserver', FakeResize)
    const observer = instrument().open()
    try {
      const target = document.querySelector('main')!, peer = document.querySelector('span')!
      const entry = (target: Element) => ({ target } as ResizeObserverEntry)
      const first = vi.fn(), second = vi.fn(), third = vi.fn()
      expect(observers).toHaveLength(0)
      const release = observer.observeSize!(target, first)
      const releaseSecond = observer.observeSize!(target, second)
      const releaseThird = observer.observeSize!(peer, third)
      expect(observers).toHaveLength(1)
      expect(observers[0].observe.mock.calls).toEqual([[target], [peer]])
      observers[0].receive([entry(target), entry(peer)])
      expect(first).toHaveBeenCalledOnce()
      expect(second).toHaveBeenCalledOnce()
      expect(third).toHaveBeenCalledOnce()
      const late = vi.fn()
      const releaseLate = observer.observeSize!(target, late)
      await checkpoint()
      expect(late).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ target }))
      releaseLate()
      release()
      expect(observers[0].unobserve).not.toHaveBeenCalled()
      releaseSecond()
      expect(observers[0].unobserve).toHaveBeenCalledWith(target)
      releaseThird()
      expect(observers[0].disconnect).toHaveBeenCalledOnce()
      observer.observeSize!(target, first)
      observers[0].receive([entry(target)])
      expect(first).toHaveBeenCalledOnce()
      observers[1].receive([entry(target)])
      expect(first).toHaveBeenCalledTimes(2)
      observer.dispose()
      expect(observers[1].disconnect).toHaveBeenCalledOnce()
    } finally { vi.unstubAllGlobals() }
  })

  it('shares visibility by root and margin and releases individual peers, cached deliveries and retired observers', async () => {
    const observers: FakeIntersection[] = []
    class FakeIntersection {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
      constructor(readonly receive: (entries: IntersectionObserverEntry[]) => void, readonly options: IntersectionObserverInit) {
        observers.push(this)
      }
    }
    vi.stubGlobal('IntersectionObserver', FakeIntersection)
    const owner = instrument().open()
    try {
      const root = document.querySelector('main')!, target = document.querySelector('span')!
      const observe = owner.observeVisibility!
      const first = vi.fn(), peer = vi.fn(), scoped = vi.fn(), cancelled = vi.fn()
      const releaseFirst = observe(target, first)
      const entry = { target, isIntersecting: true } as IntersectionObserverEntry
      observers[0]!.receive([entry])
      const releasePeer = observe(target, peer)
      observe(target, scoped, { root, rootMargin: '120px' })
      observe(target, cancelled)()
      expect(observers.map(observer => observer.options)).toEqual([{ root: null, rootMargin: '0px' }, { root, rootMargin: '120px' }])
      await checkpoint()
      expect(first).toHaveBeenCalledExactlyOnceWith({ visible: true, detail: entry })
      expect(peer).toHaveBeenCalledExactlyOnceWith({ visible: true, detail: entry })
      expect(scoped).not.toHaveBeenCalled()
      expect(cancelled).not.toHaveBeenCalled()
      releaseFirst()
      expect(observers[0]!.disconnect).not.toHaveBeenCalled()
      releasePeer()
      expect(observers[0]!.disconnect).toHaveBeenCalledOnce()
      observers[0]!.receive([entry])
      expect(peer).toHaveBeenCalledOnce()
      owner.dispose()
      observers[1]!.receive([entry])
      expect(scoped).not.toHaveBeenCalled()
      expect(observers[1]!.disconnect).toHaveBeenCalledOnce()
    } finally { vi.unstubAllGlobals() }
  })

  it('keeps skipped content hidden across intersection deliveries and wakes both pools on beforematch', async () => {
    const deliveries: Array<(entries: IntersectionObserverEntry[]) => void> = []
    vi.stubGlobal('IntersectionObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
      constructor(receive: (entries: IntersectionObserverEntry[]) => void) { deliveries.push(receive) }
    })
    try {
      const owner = instrument().open()
      const target = document.querySelector('span')!
      const receive = vi.fn(), peer = vi.fn(), late = vi.fn()
      const unsubscribe = owner.observeVisibility!(target, receive)
      owner.observeVisibility!(target, peer, { rootMargin: '120px' })
      const skipped = Object.assign(new Event('contentvisibilityautostatechange'), { skipped: true })
      target.dispatchEvent(skipped)
      expect(owner.isSkipped(target)).toBe(true)
      expect(receive).toHaveBeenLastCalledWith({ visible: false, detail: skipped, source: 'content-visibility' })
      expect(peer).toHaveBeenLastCalledWith({ visible: false, detail: skipped, source: 'content-visibility' })
      const entry = { target, isIntersecting: true } as IntersectionObserverEntry
      deliveries[0]!([entry])
      expect(receive).toHaveBeenLastCalledWith({ visible: false, detail: entry })
      owner.observeVisibility!(target, late)()
      const match = new Event('beforematch')
      target.dispatchEvent(match)
      await checkpoint()
      expect(owner.isSkipped(target)).toBe(false)
      expect(late).not.toHaveBeenCalled()
      expect(receive).toHaveBeenLastCalledWith({ visible: true, detail: match, source: 'beforematch' })
      expect(peer).toHaveBeenLastCalledWith({ visible: true, detail: match, source: 'beforematch' })
      deliveries[0]!([entry])
      expect(receive).toHaveBeenLastCalledWith({ visible: true, detail: entry })
      unsubscribe()
      owner.dispose()
      receive.mockClear(); peer.mockClear()
      target.dispatchEvent(skipped)
      deliveries[1]!([entry])
      expect(receive).not.toHaveBeenCalled()
      expect(peer).not.toHaveBeenCalled()
    } finally { vi.unstubAllGlobals() }
  })

  it('reports viewport skip only across agreeing pools and detects skipped ancestors without geometry reads', () => {
    const deliveries: Array<(entries: IntersectionObserverEntry[]) => void> = []
    vi.stubGlobal('IntersectionObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
      constructor(receive: (entries: IntersectionObserverEntry[]) => void) { deliveries.push(receive) }
    })
    try {
      const owner = instrument().open()
      const target = document.querySelector('span')!
      const parent = target.parentElement!
      owner.observeVisibility!(target, vi.fn())
      const releaseMargin = owner.observeVisibility!(target, vi.fn(), { rootMargin: '120px' })
      owner.observeVisibility!(target, vi.fn(), { root: parent })
      const outside = { target, isIntersecting: false } as IntersectionObserverEntry
      deliveries[0]!([outside])
      expect(owner.isSkipped(target)).toBe(false)
      deliveries[1]!([outside])
      expect(owner.isSkipped(target)).toBe(true)
      deliveries[1]!([{ ...outside, isIntersecting: true }])
      expect(owner.isSkipped(target)).toBe(false)
      parent.dispatchEvent(Object.assign(new Event('contentvisibilityautostatechange'), { skipped: true }))
      expect(owner.isSkipped(target)).toBe(true)
      parent.dispatchEvent(new Event('beforematch'))
      expect(owner.isSkipped(target)).toBe(false)
      releaseMargin()
      expect(owner.isSkipped(target)).toBe(true)
      target.dispatchEvent(new Event('beforematch'))
      expect(owner.isSkipped(target)).toBe(false)
      owner.dispose()
      expect(owner.isSkipped(target)).toBe(false)
    } finally { vi.unstubAllGlobals() }
  })

  it('constructs lazily, unions the actual body/html interests and stays idle without polling', async () => {
    const f = instrument()
    const owner = f.open()
    expect(f.create).not.toHaveBeenCalled()
    const receive = recordSpy()
    const resident = owner.subscribe([
      interest(document.body, { childList: true, subtree: true, attributeFilter: ['data-probe-a'] }),
      interest(document.documentElement, { attributes: true, attributeFilter: ['data-probe-theme'] }),
    ], receive)
    const text = owner.subscribe([
      interest(document.body, { characterData: true, attributes: true, attributeFilter: ['data-probe-b'] }),
    ], receive)
    expect(f.create).toHaveBeenCalledOnce()
    expect(f.live()).toBe(1)
    expect(f.instances[0]!.observed.get(document.body)).toEqual({
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['data-probe-a', 'data-probe-b'],
    })
    expect(f.instances[0]!.observed.get(document.documentElement)).toEqual({
      childList: false, subtree: false, characterData: false, attributes: true, attributeFilter: ['data-probe-theme'],
    })
    document.body.style.color = 'red'
    document.body.className = 'unrelated'
    await checkpoint()
    expect(receive).not.toHaveBeenCalled()
    expect(f.instances[0]!.callbacks).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    text.unsubscribe()
    expect(f.instances[0]!.observed.get(document.body)).toEqual({
      childList: true, subtree: true, characterData: false, attributes: true, attributeFilter: ['data-probe-a'],
    })
    resident.unsubscribe()
    expect(f.live()).toBe(0)
  })

  it('routes actual records by target, subtree, mutation type and attribute filter without duplicate delivery', async () => {
    const f = instrument()
    const owner = f.open()
    const direct = recordSpy(), tree = recordSpy(), attributes = recordSpy(), root = recordSpy(), text = recordSpy()
    owner.subscribe([interest(document.body, { childList: true })], direct)
    owner.subscribe([interest(document.body, { childList: true, subtree: true })], tree)
    const attributeInterest = interest(document.body, { attributeFilter: ['data-probe-a'], subtree: true })
    owner.subscribe([attributeInterest, attributeInterest], attributes)
    owner.subscribe([interest(document.documentElement, { attributeFilter: ['data-probe-theme'] })], root)
    owner.subscribe([interest(document.body, { characterData: true, subtree: true })], text)
    const span = document.querySelector('span')!
    span.appendChild(document.createElement('b'))
    document.body.appendChild(document.createElement('section'))
    span.setAttribute('data-probe-a', 'nested')
    document.body.setAttribute('data-probe-a', 'body')
    document.documentElement.setAttribute('data-probe-theme', 'dark')
    span.setAttribute('data-probe-theme', 'not-the-root')
    document.head.setAttribute('data-probe-a', 'outside-body')
    span.firstChild!.textContent = 'changed text'
    await checkpoint()
    expect(direct).toHaveBeenCalledOnce()
    expect(direct.mock.calls[0]![0]).toHaveLength(1)
    expect(direct.mock.calls[0]![0][0]!.target).toBe(document.body)
    expect(tree.mock.calls[0]![0]).toHaveLength(2)
    expect(attributes.mock.calls[0]![0]).toHaveLength(2)
    expect(root.mock.calls[0]![0]).toHaveLength(1)
    expect(root.mock.calls[0]![0][0]!.target).toBe(document.documentElement)
    expect(text.mock.calls[0]![0][0]!.type).toBe('characterData')
    expect(text.mock.calls[0]![0][0]).toBeInstanceOf(MutationRecord)
    expect(f.create).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('observes unrestricted attributes only for an explicit consumer and narrows again after it leaves', async () => {
    const f = instrument()
    const owner = f.open()
    const filtered = recordSpy(), all = recordSpy()
    owner.subscribe([interest(document.body, { attributeFilter: ['data-probe-a'] })], filtered)
    const broad = owner.subscribe([interest(document.body, { attributes: true })], all)
    expect(f.instances[0]!.observed.get(document.body)?.attributeFilter).toBeUndefined()
    document.body.style.opacity = '0.5'
    document.body.setAttribute('data-probe-a', 'queued')
    broad.unsubscribe()
    expect(filtered).toHaveBeenCalledOnce()
    expect(names(filtered.mock.calls[0]![0])).toEqual(['data-probe-a'])
    expect(all).not.toHaveBeenCalled()
    expect(f.instances[0]!.observed.get(document.body)?.attributeFilter).toEqual(['data-probe-a'])
    await checkpoint()
    const before = f.instances[0]!.callbacks
    document.body.style.opacity = '0.7'
    await checkpoint()
    expect(f.instances[0]!.callbacks).toBe(before)
  })

  it('preserves queued records for existing consumers and never gives a new subscriber old records', async () => {
    const f = instrument()
    const owner = f.open()
    const old = recordSpy(), fresh = recordSpy()
    const spec = interest(document.body, { attributeFilter: ['data-probe-a'] })
    owner.subscribe([spec], old)
    document.body.setAttribute('data-probe-a', 'before-registration')
    owner.subscribe([spec], fresh)
    expect(old).toHaveBeenCalledOnce()
    expect(fresh).not.toHaveBeenCalled()
    document.body.setAttribute('data-probe-a', 'after-registration')
    await checkpoint()
    expect(old).toHaveBeenCalledTimes(2)
    expect(fresh).toHaveBeenCalledOnce()
  })

  it('flushes pending records under the previous interests before applying updated filters', async () => {
    const f = instrument()
    const owner = f.open()
    const receive = recordSpy(), peer = recordSpy()
    const sub = owner.subscribe([interest(document.body, { attributeFilter: ['data-probe-a'] })], receive)
    owner.subscribe([interest(document.body, { childList: true })], peer)
    document.body.setAttribute('data-probe-a', 'old-filter')
    document.body.appendChild(document.createElement('aside'))
    sub.update([interest(document.documentElement, { attributeFilter: ['data-probe-b'] })])
    expect(names(receive.mock.calls[0]![0])).toEqual(['data-probe-a'])
    expect(peer).toHaveBeenCalledOnce()
    document.body.setAttribute('data-probe-a', 'retired-filter')
    document.documentElement.setAttribute('data-probe-b', 'new-filter')
    await checkpoint()
    expect(receive).toHaveBeenCalledTimes(2)
    expect(names(receive.mock.calls[1]![0])).toEqual(['data-probe-b'])
    expect(f.create).toHaveBeenCalledOnce()
  })

  it('retires one consumer immediately without losing a peer queued record and rejects late native delivery after restart', async () => {
    const f = instrument()
    const owner = f.open()
    const receive = recordSpy(), peer = recordSpy(), fresh = recordSpy()
    const spec = interest(document.body, { attributeFilter: ['data-probe-a'] })
    const old = owner.subscribe([spec], receive)
    const sibling = owner.subscribe([spec], peer)
    document.body.setAttribute('data-probe-a', 'queued')
    old.unsubscribe()
    expect(receive).not.toHaveBeenCalled()
    expect(peer).toHaveBeenCalledOnce()
    const actualRecords = peer.mock.calls[0]![0] as MutationRecord[]
    sibling.unsubscribe()
    expect(f.live()).toBe(0)
    expect(old.active).toBe(false)
    old.update([spec])
    expect(f.live()).toBe(0)
    document.body.setAttribute('data-probe-a', 'while-disabled')
    const next = owner.subscribe([spec], fresh)
    expect(f.create).toHaveBeenCalledTimes(2)
    expect(f.live()).toBe(1)
    f.instances[0]!.receive(actualRecords)
    await checkpoint()
    expect(fresh).not.toHaveBeenCalled()
    document.body.setAttribute('data-probe-a', 'current')
    await checkpoint()
    expect(fresh).toHaveBeenCalledOnce()
    next.unsubscribe()
    next.unsubscribe()
    expect(f.live()).toBe(0)
  })

  it('supports a paused consumer without observing, and resumes without replaying its paused interval', async () => {
    const f = instrument()
    const owner = f.open()
    const receive = recordSpy()
    const sub = owner.subscribe([], receive)
    expect(sub.active).toBe(true)
    expect(f.create).not.toHaveBeenCalled()
    const spec = interest(document.body, { childList: true })
    sub.update([spec])
    document.body.appendChild(document.createElement('div'))
    sub.update([])
    expect(receive).toHaveBeenCalledOnce()
    expect(f.live()).toBe(0)
    document.body.appendChild(document.createElement('div'))
    sub.update([spec])
    await checkpoint()
    expect(receive).toHaveBeenCalledOnce()
    expect(f.live()).toBe(1)
    sub.unsubscribe()
    expect(f.live()).toBe(0)
  })

  it('contains synchronous callback failures and async rejections while continuing to deliver peers', async () => {
    const f = instrument()
    const owner = f.open()
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    const peer = recordSpy()
    const spec = interest(document.body, { childList: true })
    owner.subscribe([spec], () => { throw new Error('broken listener') })
    owner.subscribe([spec], async () => { throw new Error('rejected listener') })
    owner.subscribe([spec], peer)
    document.body.appendChild(document.createElement('div'))
    await checkpoint()
    expect(peer).toHaveBeenCalledOnce()
    expect(report).toHaveBeenCalledTimes(2)
    document.body.appendChild(document.createElement('div'))
    await checkpoint()
    expect(peer).toHaveBeenCalledTimes(2)
    expect(report).toHaveBeenCalledTimes(4)
    owner.dispose()
    expect(f.live()).toBe(0)
  })

  it('handles unsubscribe/new subscription during dispatch without giving the newcomer an earlier mutation', async () => {
    const f = instrument()
    const owner = f.open()
    const a: string[] = [], b = recordSpy(), c = recordSpy()
    const spec = interest(document.body, { attributeFilter: ['data-probe-first', 'data-probe-before', 'data-probe-after'] })
    let changed = false
    owner.subscribe([spec], (records) => {
      a.push(...names(records))
      if (changed) return
      changed = true
      document.body.setAttribute('data-probe-before', 'before-newcomer')
      retired.unsubscribe()
      owner.subscribe([spec], c)
      document.body.setAttribute('data-probe-after', 'after-newcomer')
    })
    const retired = owner.subscribe([spec], b)
    document.body.setAttribute('data-probe-first', 'first')
    await checkpoint()
    expect(a).toEqual(['data-probe-first', 'data-probe-before', 'data-probe-after'])
    expect(b).not.toHaveBeenCalled()
    expect(c).toHaveBeenCalledOnce()
    expect(names(c.mock.calls[0]![0])).toEqual(['data-probe-after'])
    expect(f.create).toHaveBeenCalledOnce()
    expect(f.live()).toBe(1)
  })

  it('preserves old filters for already captured deliveries when a peer reconfigures during dispatch', async () => {
    const f = instrument()
    const owner = f.open()
    const peer = recordSpy()
    const spec = interest(document.body, { attributeFilter: ['data-probe-first', 'data-probe-before'] })
    let changed = false
    owner.subscribe([spec], () => {
      if (changed) return
      changed = true
      document.body.setAttribute('data-probe-before', 'queued-under-old-filter')
      target.update([interest(document.documentElement, { attributeFilter: ['data-probe-after'] })])
    })
    const target = owner.subscribe([spec], peer)
    document.body.setAttribute('data-probe-first', 'first')
    await checkpoint()
    expect(peer.mock.calls.map(call => names(call[0] as MutationRecord[]))).toEqual([['data-probe-first'], ['data-probe-before']])
    document.documentElement.setAttribute('data-probe-after', 'current')
    await checkpoint()
    expect(names(peer.mock.calls[2]![0])).toEqual(['data-probe-after'])
  })

  it('releases the last native observer from its callback and starts a clean replacement lifetime', async () => {
    const f = instrument()
    const owner = f.open()
    const fresh = recordSpy()
    let calls = 0
    const spec = interest(document.body, { attributes: true })
    const original = owner.subscribe([spec], () => {
      calls++
      document.body.setAttribute('data-probe-before', 'retired-queued-record')
      original.unsubscribe()
      expect(f.live()).toBe(0)
      document.body.setAttribute('data-probe-disabled', 'between-lifetimes')
      owner.subscribe([spec], fresh)
      document.body.setAttribute('data-probe-after', 'replacement-record')
    })
    document.body.setAttribute('data-probe-first', 'first')
    await checkpoint()
    expect(calls).toBe(1)
    expect(f.create).toHaveBeenCalledTimes(2)
    expect(fresh).toHaveBeenCalledOnce()
    expect(names(fresh.mock.calls[0]![0])).toEqual(['data-probe-after'])
    expect(f.live()).toBe(1)
    owner.dispose()
    expect(f.live()).toBe(0)
  })

  it('stops dispatch on owner disposal, rejects retired updates/subscriptions, and releases every target', async () => {
    const f = instrument()
    const owner = f.open()
    const peer = recordSpy(), retired = recordSpy()
    const spec = interest(document.body, { childList: true })
    const old = owner.subscribe([spec], () => { owner.dispose() })
    owner.subscribe([spec], peer)
    document.body.appendChild(document.createElement('div'))
    await checkpoint()
    expect(peer).not.toHaveBeenCalled()
    expect(old.active).toBe(false)
    old.update([spec])
    const next = owner.subscribe([spec], retired)
    expect(next.active).toBe(false)
    next.update([spec])
    document.body.appendChild(document.createElement('div'))
    await checkpoint()
    expect(retired).not.toHaveBeenCalled()
    expect(f.create).toHaveBeenCalledOnce()
    expect(f.live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('copies interests and filters so caller edits take effect only on an explicit update', async () => {
    const f = instrument()
    const owner = f.open()
    const receive = recordSpy()
    const options = { subtree: false, attributeFilter: ['data-probe-a'] }
    const spec = interest(document.body, options)
    const sub = owner.subscribe([spec], receive)
    options.subtree = true
    options.attributeFilter.push('data-probe-b')
    document.body.setAttribute('data-probe-b', 'not-yet')
    document.querySelector('span')!.setAttribute('data-probe-a', 'not-in-old-subtree')
    await checkpoint()
    expect(receive).not.toHaveBeenCalled()
    sub.update([spec])
    document.querySelector('span')!.setAttribute('data-probe-b', 'updated')
    await checkpoint()
    expect(names(receive.mock.calls[0]![0])).toEqual(['data-probe-b'])
  })

  it('retains removal ancestry for later descendant records present in the shared native batch', async () => {
    const f = instrument()
    const owner = f.open()
    const left = document.querySelector('main')!
    const right = document.createElement('aside')
    document.body.appendChild(right)
    const child = left.querySelector('span')!
    const a = recordSpy(), b = recordSpy()
    const options = { childList: true, subtree: true, attributes: true }
    owner.subscribe([interest(left, options)], a)
    owner.subscribe([interest(right, options)], b)
    child.setAttribute('data-probe-a', 'before-move')
    right.appendChild(child)
    child.setAttribute('data-probe-b', 'after-move')
    await checkpoint()
    // jsdom omits native transient registrations; the right root supplies the real post-move record.
    expect(names(a.mock.calls[0]![0])).toEqual(['data-probe-a', 'childList', 'data-probe-b'])
    expect(names(b.mock.calls[0]![0])).toEqual(['childList', 'data-probe-b'])
  })

  it('rejects invalid or foreign interests without consuming queued valid changes', async () => {
    const f = instrument()
    const owner = f.open()
    const receive = recordSpy()
    const sub = owner.subscribe([interest(document.body, { childList: true })], receive)
    document.body.appendChild(document.createElement('div'))
    expect(() => { sub.update([interest(document.body, {})]) }).toThrow(TypeError)
    expect(() => owner.subscribe([interest(document.body, { attributes: false, attributeFilter: ['style'] })], vi.fn())).toThrow(TypeError)
    const foreign = document.implementation.createHTMLDocument('foreign')
    expect(() => owner.subscribe([interest(foreign.body, { childList: true })], vi.fn())).toThrow(/owning Document/)
    await checkpoint()
    expect(receive).toHaveBeenCalledOnce()
    expect(sub.active).toBe(true)
    expect(f.live()).toBe(1)
  })

  it('keeps distinct Document owners independent and disconnects both completely', async () => {
    const f = instrument()
    const other = document.implementation.createHTMLDocument('other')
    const first = f.open(), second = f.open(other)
    const a = recordSpy(), b = recordSpy()
    first.subscribe([interest(document.body, { childList: true })], a)
    second.subscribe([interest(other.body, { childList: true })], b)
    document.body.appendChild(document.createElement('div'))
    await checkpoint()
    expect(a).toHaveBeenCalledOnce()
    expect(b).not.toHaveBeenCalled()
    expect(f.live()).toBe(2)
    first.dispose()
    other.body.appendChild(other.createElement('div'))
    await checkpoint()
    expect(b).toHaveBeenCalledOnce()
    expect(f.live()).toBe(1)
    second.dispose()
    expect(f.live()).toBe(0)
  })
})
