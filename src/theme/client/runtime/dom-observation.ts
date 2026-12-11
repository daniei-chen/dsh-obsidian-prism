/** Owner-scoped native DOM observation; consumers share one live observer for their Document. */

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
export type PrismDomSubscribe = (interests: readonly PrismDomInterest[], receive: PrismDomReceiver) => PrismDomSubscription

/** Subscribe to native border/content box delivery for one element. */
export type PrismObserveSize = (target: Element, receive: (entry: ResizeObserverEntry) => void) => () => void

/** Visibility shares a native observer for each root and margin. */
export type PrismObserveVisibility = (
  target: Element,
  receive: (state: { visible: boolean; detail: IntersectionObserverEntry }) => void,
  options?: Pick<IntersectionObserverInit, 'root' | 'rootMargin'>,
) => () => void

/** One Document's observation owner; disposal permanently retires all of its subscriptions. */
export interface PrismDomObservation {
  subscribe: PrismDomSubscribe
  observeSize?: PrismObserveSize
  observeVisibility?: PrismObserveVisibility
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
 * target; no timers or DOM scans are added. Registration and update can synchronously flush older
 * consumers, while new consumers never receive records captured before their registration.
 * @param doc - Document whose native roots and descendants this owner observes.
 * @param createObserver - Native callback factory, replaceable by an instrumented implementation.
 * @returns Owner-bound subscription and permanent disposal capabilities.
 */
export function createPrismDomObserver(
  doc: Document,
  createObserver: PrismDomObserverFactory = receive => new MutationObserver(receive),
): PrismDomObservation {
  const consumers = new Set<Consumer>()
  const deliveries: Array<{ consumer: Consumer; records: MutationRecord[] }> = []
  let observer: PrismDomNativeObserver | undefined
  let plans = new Map<Node, MutationObserverInit>()
  let dispatching = false
  let disposed = false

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

  // The beta.10 visibility broker pools native observers by scroll root and
  // margin. Each subscription owns only its callback and its target lifetime.
  const Intersection = (doc.defaultView as (Window & { IntersectionObserver?: typeof IntersectionObserver }) | null)?.IntersectionObserver
  type VisibilityListener = { receive: Parameters<PrismObserveVisibility>[1] }
  type VisibilityTarget = { listeners: Set<VisibilityListener>; last?: IntersectionObserverEntry }
  type VisibilityPool = { observer: IntersectionObserver; targets: Map<Element, VisibilityTarget> }
  const visibilityPools = new Map<IntersectionObserverInit['root'], Map<string, VisibilityPool>>()
  const deliverVisibility = (listener: VisibilityListener, detail: IntersectionObserverEntry) => {
    try { listener.receive({ visible: detail.isIntersecting, detail }) } catch (error) { reportError(error) }
  }
  const observeVisibility: PrismObserveVisibility | undefined = Intersection && ((target, receive, options) => {
    const root = options?.root ?? null
    const margin = options?.rootMargin ?? '0px'
    if (disposed || target.ownerDocument !== doc || root && root !== doc && root.ownerDocument !== doc) return () => {}
    const pools = visibilityPools.get(root) ?? new Map<string, VisibilityPool>()
    let pool = pools.get(margin)
    if (!pool) {
      const targets = new Map<Element, VisibilityTarget>()
      const observer = new Intersection(entries => {
        for (const entry of entries) {
          const observed = targets.get(entry.target)
          if (!observed) continue
          observed.last = entry
          for (const listener of [...observed.listeners]) {
            if (observed.listeners.has(listener)) deliverVisibility(listener, entry)
          }
        }
      }, { root, rootMargin: margin })
      pool = { observer, targets }
      pools.set(margin, pool)
      visibilityPools.set(root, pools)
    }
    const { observer, targets } = pool
    let observed = targets.get(target)
    if (!observed) {
      observed = { listeners: new Set() }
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
      if (targets.size) observer.unobserve(target)
      else {
        observer.disconnect()
        pools.delete(margin)
        if (!pools.size) visibilityPools.delete(root)
      }
    }
  })
  const capture = (records: MutationRecord[]): void => {
    if (records.length === 0) return
    const ancestors = ancestry(records)
    for (const consumer of consumers) {
      const selected = records.filter(record => consumer.interests.some(interest => matches(interest, record, ancestors.get(record))))
      if (selected.length > 0) deliveries.push({ consumer, records: selected })
    }
  }
  const dispatch = (): void => {
    if (dispatching) return
    dispatching = true
    try {
      for (let delivery = deliveries.shift(); delivery !== undefined; delivery = deliveries.shift()) {
        if (!consumers.has(delivery.consumer)) continue
        try {
          const result = delivery.consumer.receive(delivery.records)
          if (result !== undefined) void result.catch(reportError)
        } catch (error) {
          reportError(error)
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
    subscribe(interests, receive) {
      const consumer: Consumer = { interests: disposed ? [] : normalize(doc, interests), receive }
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
          configure()
          dispatch()
        },
      }
    },
    dispose() {
      disposed = true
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
    },
  }
}
