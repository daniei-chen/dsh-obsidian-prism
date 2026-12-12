/** Owner-scoped native DOM observation; consumers share one live observer for their Document. */
import { createPrismDomTasks, type PrismDomTasks } from './dom-tasks.ts'
import { isEditorChildListChurn } from './mutation-scope.ts'
import { readPrismPerformanceCaps } from './performance-caps.ts'

/** Native operations needed to preserve queued records when observation options change. */
export type PrismDomNativeObserver = Pick<MutationObserver, 'observe' | 'disconnect' | 'takeRecords'>

/**
 * Injectable native construction; the callback receives original browser mutation records.
 * @param receive - Native batch delivery callback.
 * @returns Minimal observer operations used by this owner.
 */
export type PrismDomObserverFactory = (receive: (records: MutationRecord[]) => void) => PrismDomNativeObserver

/**
 * Observation options used by Prism's body and document-element consumers.
 * Request childList with subtree when removed-descendant ancestry must be preserved;
 * only requested mutation types are enabled on the native observer.
 */
export interface PrismDomInterest {
  target: Node
  options: Pick<MutationObserverInit, 'childList' | 'attributes' | 'characterData' | 'subtree' | 'attributeFilter'>
}

/**
 * Receive each matching native record once, even with overlapping interests.
 * @param records - Original records selected for this consumer.
 * @returns Optional asynchronous work whose rejection is reported without blocking peers.
 */
export type PrismDomReceiver = (records: readonly MutationRecord[]) => void | Promise<void>

/** One consumer lifetime; removing it prevents delivery of batches already waiting for dispatch. */
export interface PrismDomSubscription {
  readonly active: boolean
  /** Replace interests; previously queued records retain the interests that captured them. */
  update: (interests: readonly PrismDomInterest[]) => void
  /** Retire this subscription and release the native observer when no interests remain. */
  unsubscribe: () => void
}

/**
 * Owner-bound capability passed unchanged to resident and deferred consumers.
 * @param interests - Native targets and requested mutation options.
 * @param receive - Consumer callback isolated from peer callbacks.
 * @returns An independently disposable subscription.
 */
interface PrismDomDeliveryOptions {
  /** Opt into low-priority delivery, with this minimum interval even when idle. */
  throttleMs?: number
  ignoreEditorChildList?: boolean
  filter?: (record: MutationRecord) => boolean
}
export type PrismDomSubscribe = (interests: readonly PrismDomInterest[], receive: PrismDomReceiver, delivery?: PrismDomDeliveryOptions) => PrismDomSubscription

/** Subscribe to native border/content box delivery for one element. */
export type PrismObserveSize = (target: Element, receive: (entry: ResizeObserverEntry) => void) => () => void

/** beta.10 rdBox: prefer logical border/content sizes, then the legacy rectangle. */
export function readPrismResizeBox(entry: ResizeObserverEntry | undefined) {
  if (!entry) return undefined
  for (const key of ['borderBoxSize', 'contentBoxSize'] as const) {
    const raw = entry[key] as readonly ResizeObserverSize[] | ResizeObserverSize | undefined
    const box = Array.isArray(raw) ? raw[0] : raw as ResizeObserverSize | undefined
    if (box && Number.isFinite(box.inlineSize) && Number.isFinite(box.blockSize)) {
      return { width: box.inlineSize, height: box.blockSize, source: key, entry }
    }
  }
  const rect = entry.contentRect
  if (rect && Number.isFinite(rect.width) && Number.isFinite(rect.height)) {
    return { width: rect.width, height: rect.height, source: 'contentRect' as const, entry }
  }
  return undefined
}

type PrismVisibilityState =
  | { visible: boolean; detail: IntersectionObserverEntry }
  | { visible: boolean; detail: Event; source: 'content-visibility' | 'beforematch' }

/** Visibility shares a native observer for each root and margin. */
export type PrismObserveVisibility = (
  target: Element,
  receive: (state: PrismVisibilityState) => void,
  options?: { root?: IntersectionObserverInit['root'] | 'nearest-scroll'; rootMargin?: string },
) => () => void

// beta.10 dom-bus.js discovers the nearest scroll wrapper without measuring it.
const SCROLL_ROOT = '[data-sidebar-scrollport], [data-radix-scroll-area-viewport], [data-ag-autoscroll], [data-testid="autoscroll-viewport"]'
function findScrollRoot(target: Element): Element | null {
  let parent = target.parentElement
  for (let depth = 0; parent && depth < 12; depth++, parent = parent.parentElement) {
    if (parent.tagName === 'BODY' || parent.tagName === 'HTML') break
    const overflowY = (parent as Element & { style?: CSSStyleDeclaration }).style?.overflowY
    if (parent.matches(SCROLL_ROOT) || overflowY === 'auto' || overflowY === 'scroll'
      || parent.classList.contains('overflow-y-auto') || parent.classList.contains('overflow-y-scroll')) return parent
  }
  return null
}

/** Queue a keyed layout read or write and return a cancellation handle. */
export type PrismFrameJob = (key: string | symbol, run: () => void) => () => void

/** One Document's observation owner; disposal permanently retires all of its subscriptions. */
export interface PrismDomObservation {
  subscribe: PrismDomSubscribe
  observeSize?: PrismObserveSize
  getSize: (target: Element) => ResizeObserverEntry | undefined
  observeVisibility?: PrismObserveVisibility
  /** Release detached targets, including cached and queued callback ownership. */
  pruneDetached: (lazy?: boolean) => number
  /** Deliver captured records to their current explicit subscriptions before a route edit. */
  drainMutations: () => readonly MutationRecord[]
  /** Drop content records while preserving document-root attribute subscribers. */
  discardMutations: () => readonly MutationRecord[]
  /** Replay caller-owned records through normal matching, filtering and pacing. */
  replayRecords: (records: readonly MutationRecord[]) => void
  isSkipped: (target: Element) => boolean
  isBusy: () => boolean
  /** Extend the shared beta.10 activity lease without writing a host-owned marker. */
  bumpBusy: (durationMs?: number) => void
  measure: PrismFrameJob
  mutate: PrismFrameJob
  tasks: PrismDomTasks
  dispose: () => void
}

interface Interest {
  target: Node
  childList: boolean
  attributes: boolean
  characterData: boolean
  subtree: boolean
  attributeFilter: readonly string[] | undefined
}

interface Consumer {
  interests: Interest[]
  receive: PrismDomReceiver
  options: PrismDomDeliveryOptions
  lastDelivery: number
  pending: MutationRecord[]
  timer?: ReturnType<typeof setTimeout>
}

function normalize(doc: Document, interests: readonly PrismDomInterest[]): Interest[] {
  return interests.map(({ target, options }) => {
    if (target !== doc && target.ownerDocument !== doc) throw new TypeError('Prism DOM targets must belong to the owning Document.')
    const attributes = options.attributes ?? options.attributeFilter !== undefined
    const childList = options.childList === true
    const characterData = options.characterData === true
    if ((!attributes && options.attributeFilter !== undefined) || (!attributes && !childList && !characterData)) {
      throw new TypeError('Prism DOM interests require a mutation type and a consistent attribute filter.')
    }
    return {
      target, attributes, childList, characterData, subtree: options.subtree === true,
      attributeFilter: options.attributeFilter === undefined ? undefined : [...new Set(options.attributeFilter)].sort(),
    }
  })
}

function union(consumers: Set<Consumer>): Map<Node, MutationObserverInit> {
  const plans = new Map<Node, MutationObserverInit>()
  for (const consumer of consumers) {
    for (const interest of consumer.interests) {
      const plan = plans.get(interest.target) ?? { childList: false, attributes: false, characterData: false, subtree: false }
      plan.childList ||= interest.childList
      plan.characterData ||= interest.characterData
      plan.subtree ||= interest.subtree
      if (interest.attributes) {
        if (!plan.attributes) {
          if (interest.attributeFilter !== undefined) plan.attributeFilter = [...interest.attributeFilter]
        } else if (plan.attributeFilter !== undefined && interest.attributeFilter !== undefined) {
          plan.attributeFilter = [...new Set([...plan.attributeFilter, ...interest.attributeFilter])].sort()
        }
        if (interest.attributeFilter === undefined) delete plan.attributeFilter
        plan.attributes = true
      }
      plans.set(interest.target, plan)
    }
  }
  return plans
}

/** Recover target ancestry across the child-list removals and moves present in this native batch. */
function ancestry(records: readonly MutationRecord[]): Map<MutationRecord, Set<Node>> {
  const parents = new Map<Node, Node | null>()
  const result = new Map<MutationRecord, Set<Node>>()
  const reversed: Array<{ record: MutationRecord; ancestors: Set<Node> }> = []
  for (const record of records.toReversed()) {
    if (record.type === 'childList') {
      for (const node of record.addedNodes) parents.set(node, null)
      for (const node of record.removedNodes) parents.set(node, record.target)
    }
    const ancestors = new Set<Node>()
    let node: Node | null = record.target
    while (node !== null && !ancestors.has(node)) {
      ancestors.add(node)
      node = parents.has(node) ? parents.get(node) ?? null : node.parentNode
    }
    result.set(record, ancestors)
    reversed.push({ record, ancestors })
  }
  const removed = new Map<Node, Set<Node>>()
  for (const { record, ancestors } of reversed.toReversed()) {
    // Native subtree observation continues on removed nodes until their removal is delivered.
    for (const [root, previous] of removed) {
      if (ancestors.has(root)) for (const parent of previous) ancestors.add(parent)
    }
    if (record.type !== 'childList') continue
    for (const node of record.removedNodes) {
      const previous = removed.get(node) ?? new Set<Node>()
      for (const parent of ancestors) previous.add(parent)
      removed.set(node, previous)
    }
  }
  return result
}

function matches(interest: Interest, record: MutationRecord, ancestors: Set<Node> | undefined): boolean {
  if (interest.target !== record.target && !(interest.subtree && ancestors?.has(interest.target))) return false
  if (record.type === 'childList') return interest.childList
  if (record.type === 'characterData') return interest.characterData
  return interest.attributes && (interest.attributeFilter === undefined
    || (record.attributeNamespace === null && record.attributeName !== null && interest.attributeFilter.includes(record.attributeName)))
}

/**
 * Create one observation owner and pass its subscribe function to every participating consumer.
 * Native construction is lazy and restarts after the final unsubscribe. Options are unioned per
 * target. Immediate subscribers add no timers. Registration and update can synchronously flush older
 * consumers, while new consumers never receive records captured before their registration.
 * @param doc - Document whose native roots and descendants this owner observes.
 * @param createObserver - Native callback factory, replaceable by an instrumented implementation.
 * @returns Owner-bound subscription and permanent disposal capabilities.
 */
export function createPrismDomObserver(
  doc: Document,
  createObserver: PrismDomObserverFactory = receive => new MutationObserver(receive),
  activity?: { isStreaming: () => boolean },
): PrismDomObservation {
  const consumers = new Set<Consumer>()
  const deliveries: Array<{ consumer: Consumer; records: MutationRecord[] }> = []
  let observer: PrismDomNativeObserver | undefined
  let plans = new Map<Node, MutationObserverInit>()
  let dispatching = false
  let disposed = false

  // beta.10 dom-bus.js keeps a 200ms busy window after wheel or scroll.
  // A monotonic deadline needs no timer or DOM attribute writes.
  const win = doc.defaultView
  const tasks = createPrismDomTasks(win)
  const now = () => win?.performance.now() ?? performance.now()
  let scrollUntil = -Infinity
  let busyUntil = -Infinity
  const bumpBusy = (durationMs = 200) => {
    if (!win || disposed) return
    const duration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 200
    busyUntil = Math.max(busyUntil, win.performance.now() + duration)
  }
  const onScroll = () => {
    if (!win || disposed) return
    scrollUntil = Math.max(scrollUntil, win.performance.now() + 200)
    bumpBusy(200)
  }
  if (activity && win) {
    win.addEventListener('wheel', onScroll, { capture: true, passive: true })
    win.addEventListener('scroll', onScroll, { capture: true, passive: true })
  }
  const isBusy = () => !disposed && (
    (win?.performance.now() ?? 0) < scrollUntil || (win?.performance.now() ?? 0) < busyUntil || activity?.isStreaming() === true
    || doc.documentElement.getAttribute('data-ag-cs-stream-active') === '1'
    || doc.documentElement.getAttribute('data-ag-cs-thought-streaming') === '1'
    || doc.documentElement.getAttribute('data-ag-perf-busy') === '1'
  )

  // beta.10 dom-bus.js shares one ResizeObserver. Give native consumers the
  // actual entry and retire their targets as soon as they release ownership.
  const Resize = (doc.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null)?.ResizeObserver
  type SizeListener = { receive: (entry: ResizeObserverEntry) => void }
  type SizeTarget = { listeners: Set<SizeListener>; last?: ResizeObserverEntry }
  const sizeTargets = new Map<Element, SizeTarget>()
  let resize: ResizeObserver | undefined
  const deliverSize = (listener: SizeListener, entry: ResizeObserverEntry) => {
    try { listener.receive(entry) } catch (error) { reportError(error) }
  }
  const observeSize: PrismObserveSize | undefined = Resize && ((target, receive) => {
    if (disposed || target.ownerDocument !== doc) return () => {}
    pruneDetached(true)
    if (!resize) {
      const current = new Resize(entries => {
        if (resize !== current) return
        for (const entry of entries) {
          const observed = sizeTargets.get(entry.target)
          if (!observed) continue
          observed.last = entry
          for (const listener of [...observed.listeners]) {
            if (observed.listeners.has(listener)) deliverSize(listener, entry)
          }
        }
      })
      resize = current
    }
    let observed = sizeTargets.get(target)
    if (!observed) {
      observed = { listeners: new Set() }
      sizeTargets.set(target, observed)
      resize.observe(target)
    }
    const listener = { receive }
    observed.listeners.add(listener)
    const last = observed.last
    if (last) {
      const current = observed
      queueMicrotask(() => {
        if (current.last === last && current.listeners.has(listener)) deliverSize(listener, last)
      })
    }
    return () => {
      if (!observed.listeners.delete(listener) || observed.listeners.size || sizeTargets.get(target) !== observed) return
      sizeTargets.delete(target)
      if (sizeTargets.size) resize?.unobserve(target)
      else { resize?.disconnect(); resize = undefined }
    }
  })

  const reportError = (error: unknown): void => { console.error('[Prism] DOM observation callback failed.', error) }

  // beta.10 dom-bus.js runs all pending reads first. Writes enqueued by
  // those reads join this frame. Reads enqueued by writes wait for the next.
  type FrameJob = { run: () => void; cancelled: boolean }
  const reads = new Map<string | symbol, FrameJob>()
  const writes = new Map<string | symbol, FrameJob>()
  let cancelFrame: (() => void) | undefined
  let flushingFrame = false
  function flushFrame() {
    cancelFrame = undefined
    if (disposed) return
    flushingFrame = true
    try {
      for (const queue of [reads, writes]) {
        const jobs = [...queue.values()]
        queue.clear()
        for (const job of jobs) {
          if (disposed || job.cancelled) continue
          try { job.run() } catch (error) { reportError(error) }
        }
      }
    } finally {
      flushingFrame = false
      scheduleFrame()
    }
  }
  function scheduleFrame() {
    if (disposed || cancelFrame || flushingFrame || (!reads.size && !writes.size)) return
    if (typeof win?.requestAnimationFrame === 'function') {
      const frame = win.requestAnimationFrame(flushFrame)
      cancelFrame = () => win.cancelAnimationFrame(frame)
    } else {
      const timer = setTimeout(flushFrame, 0)
      cancelFrame = () => clearTimeout(timer)
    }
  }
  const enqueue = (queue: typeof reads): PrismFrameJob => (key, run) => {
    if (disposed) return () => {}
    const job: FrameJob = { run, cancelled: false }
    queue.set(key, job)
    scheduleFrame()
    return () => {
      job.cancelled = true
      if (queue.get(key) === job) queue.delete(key)
      if (!reads.size && !writes.size) {
        cancelFrame?.()
        cancelFrame = undefined
      }
    }
  }

  // The beta.10 visibility broker pools native observers by scroll root and
  // margin. Each subscription owns only its callback and its target lifetime.
  const Intersection = (doc.defaultView as (Window & { IntersectionObserver?: typeof IntersectionObserver }) | null)?.IntersectionObserver
  type VisibilityListener = { receive: Parameters<PrismObserveVisibility>[1] }
  type VisibilityTarget = { listeners: Set<VisibilityListener>; viewport: boolean; intersecting?: boolean; last?: PrismVisibilityState }
  type VisibilityPool = { observer: IntersectionObserver; targets: Map<Element, VisibilityTarget> }
  const visibilityPools = new Map<IntersectionObserverInit['root'], Map<string, VisibilityPool>>()
  const visibilityTargets = new Map<Element, Set<VisibilityTarget>>()
  let skipped = new WeakSet<Element>()
  const isContentSkipped = (target: Element) => {
    let seen: Element | null = target
    for (let depth = 0; seen && depth <= 12; depth++, seen = seen.parentElement) {
      if (skipped.has(seen)) return true
    }
    return false
  }
  const isSkipped = (target: Element) => {
    if (disposed || target.ownerDocument !== doc) return false
    if (isContentSkipped(target)) return true
    const observations = visibilityTargets.get(target)
    if (!observations) return false
    let hasViewport = false
    for (const observation of observations) {
      if (!observation.viewport) continue
      if (observation.intersecting !== false) return false
      hasViewport = true
    }
    return hasViewport
  }
  const deliverVisibility = (listener: VisibilityListener, state: PrismVisibilityState) => {
    try { listener.receive(state) } catch (error) { reportError(error) }
  }
  const updateVisibility = (target: VisibilityTarget, state: PrismVisibilityState) => {
    target.last = state
    for (const listener of [...target.listeners]) {
      if (target.listeners.has(listener)) deliverVisibility(listener, state)
    }
  }
  const onVisibilityEvent = (event: Event) => {
    const target = event.target as Element | null
    if (target?.nodeType !== 1) return
    const source = event.type === 'beforematch' ? 'beforematch' : 'content-visibility'
    const visible = source === 'beforematch' || !(event as Event & { skipped?: boolean }).skipped
    if (visible) skipped.delete(target)
    else skipped.add(target)
    const observations = visibilityTargets.get(target)
    if (!observations) return
    for (const observed of [...observations]) {
      if (!observations.has(observed)) continue
      if (source === 'beforematch') delete observed.intersecting
      updateVisibility(observed, { visible, detail: event, source })
    }
  }
  const stopVisibilityEvents = () => {
    skipped = new WeakSet()
    doc.removeEventListener('contentvisibilityautostatechange', onVisibilityEvent, true)
    doc.removeEventListener('beforematch', onVisibilityEvent, true)
  }
  const observeVisibility: PrismObserveVisibility | undefined = Intersection && ((target, receive, options) => {
    const root = options?.root === 'nearest-scroll' ? findScrollRoot(target) : options?.root ?? null
    const margin = options?.rootMargin ?? '0px'
    if (disposed || target.ownerDocument !== doc || root && root !== doc && root.ownerDocument !== doc) return () => {}
    pruneDetached(true)
    const pools = visibilityPools.get(root) ?? new Map<string, VisibilityPool>()
    let pool = pools.get(margin)
    if (!pool) {
      const targets = new Map<Element, VisibilityTarget>()
      const observer = new Intersection(entries => {
        for (const entry of entries) {
          const observed = targets.get(entry.target)
          if (!observed) continue
          observed.intersecting = entry.isIntersecting
          updateVisibility(observed, { visible: entry.isIntersecting && !isContentSkipped(entry.target), detail: entry })
        }
      }, { root, rootMargin: margin })
      pool = { observer, targets }
      pools.set(margin, pool)
      visibilityPools.set(root, pools)
    }
    const { observer, targets } = pool
    let observed = targets.get(target)
    if (!observed) {
      observed = { listeners: new Set(), viewport: root === null }
      if (!visibilityTargets.size) {
        doc.addEventListener('contentvisibilityautostatechange', onVisibilityEvent, true)
        doc.addEventListener('beforematch', onVisibilityEvent, true)
      }
      const observations = visibilityTargets.get(target) ?? new Set()
      observations.add(observed)
      visibilityTargets.set(target, observations)
      targets.set(target, observed)
      observer.observe(target)
    }
    const listener = { receive }
    observed.listeners.add(listener)
    const last = observed.last
    if (last) {
      const current = observed
      queueMicrotask(() => {
        if (current.last === last && current.listeners.has(listener)) deliverVisibility(listener, last)
      })
    }
    return () => {
      if (!observed.listeners.delete(listener) || observed.listeners.size || targets.get(target) !== observed) return
      targets.delete(target)
      const observations = visibilityTargets.get(target)
      observations?.delete(observed)
      if (!observations?.size) visibilityTargets.delete(target)
      if (!visibilityTargets.size) stopVisibilityEvents()
      if (targets.size) observer.unobserve(target)
      else {
        observer.disconnect()
        pools.delete(margin)
        if (!pools.size) visibilityPools.delete(root)
      }
    }
  })
  let lastPruneAt = -Infinity
  function pruneDetached(lazy = false): number {
    if (disposed) return 0
    const time = now()
    if (lazy && sizeTargets.size + visibilityTargets.size < 32 && time - lastPruneAt < 1000) return 0
    lastPruneAt = time
    let removed = 0
    for (const [element, observed] of sizeTargets) {
      if (element.isConnected) continue
      observed.listeners.clear()
      sizeTargets.delete(element)
      resize?.unobserve(element)
      removed++
    }
    if (!sizeTargets.size) { resize?.disconnect(); resize = undefined }
    for (const [root, pools] of visibilityPools) {
      for (const [margin, pool] of pools) {
        for (const [element, observed] of pool.targets) {
          if (element.isConnected && (!root || root === doc || root.isConnected)) continue
          observed.listeners.clear()
          pool.targets.delete(element)
          const observations = visibilityTargets.get(element)
          observations?.delete(observed)
          if (!observations?.size) { visibilityTargets.delete(element); removed++ }
          pool.observer.unobserve(element)
        }
        if (!pool.targets.size) { pool.observer.disconnect(); pools.delete(margin) }
      }
      if (!pools.size) visibilityPools.delete(root)
    }
    if (!visibilityTargets.size) stopVisibilityEvents()
    return removed
  }
  const capture = (records: MutationRecord[]): void => {
    if (records.length === 0) return
    const ancestors = ancestry(records)
    const editorChurn = new Map<MutationRecord, boolean>()
    for (const consumer of consumers) {
      try {
        const selected = records.filter(record => {
          if (!consumer.interests.some(interest => matches(interest, record, ancestors.get(record)))) return false
          if (consumer.options.ignoreEditorChildList && record.type === 'childList') {
            const ignored = editorChurn.get(record) ?? isEditorChildListChurn(record)
            editorChurn.set(record, ignored)
            if (ignored) return false
          }
          return consumer.options.filter?.(record) ?? true
        })
        if (selected.length > 0) deliveries.push({ consumer, records: selected })
      } catch (error) { reportError(error) }
    }
  }
  const flush = (consumer: Consumer): void => {
    clearTimeout(consumer.timer)
    delete consumer.timer
    const batch = consumer.pending
    consumer.pending = []
    if (!consumers.has(consumer) || !batch.length) return
    consumer.lastDelivery = now()
    try {
      const result = consumer.receive(batch)
      if (result !== undefined) void result.catch(reportError)
    } catch (error) { reportError(error) }
  }
  const dispatch = (): void => {
    if (dispatching) return
    dispatching = true
    try {
      for (let delivery = deliveries.shift(); delivery !== undefined; delivery = deliveries.shift()) {
        const { consumer, records } = delivery
        if (!consumers.has(consumer)) continue
        for (const record of records) consumer.pending.push(record)
        const throttle = consumer.options.throttleMs
        const interval = throttle === undefined ? 0 : isBusy()
          ? Math.max(throttle, readPrismPerformanceCaps(doc).lowPriorityThrottleMs)
          : throttle
        const remaining = interval - (now() - consumer.lastDelivery)
        if (remaining <= 0) flush(consumer)
        else if (consumer.timer === undefined) {
          consumer.timer = setTimeout(() => flush(consumer), Math.max(16, remaining))
        }
      }
    } finally {
      dispatching = false
    }
  }
  const drain = (): void => { if (observer !== undefined) capture(observer.takeRecords()) }
  const configure = (): void => {
    const next = union(consumers)
    const unchanged = next.size === plans.size
      && [...next].every(([target, options]) => JSON.stringify(options) === JSON.stringify(plans.get(target)))
    if (unchanged) return
    observer?.disconnect()
    plans = next
    if (next.size === 0) { observer = undefined; return }
    if (observer === undefined) {
      const current = createObserver((records) => {
        if (observer !== current) return
        capture(records)
        dispatch()
      })
      observer = current
    }
    for (const [target, options] of next) observer.observe(target, options)
  }

  return {
    ...(observeSize ? { observeSize } : {}),
    ...(observeVisibility ? { observeVisibility } : {}),
    getSize: target => disposed ? undefined : sizeTargets.get(target)?.last,
    pruneDetached,
    drainMutations() {
      if (disposed) return []
      const records = observer?.takeRecords() ?? []
      capture(records)
      dispatch()
      return records
    },
    discardMutations() {
      if (disposed) return []
      const records = observer?.takeRecords() ?? []
      // The upstream separate root-attribute slot survives content discards.
      capture(records.filter(record => record.type === 'attributes'
        && (record.target === doc.documentElement || record.target === doc.body)))
      dispatch()
      return records
    },
    replayRecords(records) {
      if (disposed) return
      capture([...records].filter(record => record.target === doc || record.target.ownerDocument === doc))
      dispatch()
    },
    isSkipped,
    isBusy,
    bumpBusy,
    measure: enqueue(reads),
    mutate: enqueue(writes),
    tasks,
    subscribe(interests, receive, options = {}) {
      const consumer: Consumer = { interests: disposed ? [] : normalize(doc, interests), receive, options,
        lastDelivery: -Infinity, pending: [] }
      if (!disposed) {
        drain()
        consumers.add(consumer)
        configure()
        dispatch()
      }
      return {
        get active() { return consumers.has(consumer) },
        update(next) {
          if (!consumers.has(consumer)) return
          const normalized = normalize(doc, next)
          drain()
          consumer.interests = normalized
          configure()
          dispatch()
        },
        unsubscribe() {
          if (!consumers.has(consumer)) return
          drain()
          consumers.delete(consumer)
          clearTimeout(consumer.timer)
          consumer.pending.length = 0
          configure()
          dispatch()
        },
      }
    },
    dispose() {
      disposed = true
      tasks.dispose()
      cancelFrame?.()
      cancelFrame = undefined
      reads.clear()
      writes.clear()
      if (activity && win) {
        win.removeEventListener('wheel', onScroll, true)
        win.removeEventListener('scroll', onScroll, true)
      }
      for (const consumer of consumers) {
        clearTimeout(consumer.timer)
        consumer.pending.length = 0
      }
      consumers.clear()
      deliveries.length = 0
      observer?.disconnect()
      observer = undefined
      plans.clear()
      for (const target of sizeTargets.values()) target.listeners.clear()
      sizeTargets.clear()
      resize?.disconnect()
      resize = undefined
      for (const pools of visibilityPools.values()) {
        for (const { observer, targets } of pools.values()) {
          for (const target of targets.values()) target.listeners.clear()
          targets.clear()
          observer.disconnect()
        }
      }
      visibilityPools.clear()
      visibilityTargets.clear()
      stopVisibilityEvents()
    },
  }
}
