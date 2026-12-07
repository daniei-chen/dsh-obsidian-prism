/** Private, disposable observation bridge for the retained host-performance controllers. */
import { createPrismDomObserver, type PrismDomInterest } from './dom-observation.ts'

interface PerformanceObservationOptions {
  observeOptions: PrismDomInterest['options']
  throttleMs: number
}

function relevant(record: MutationRecord): boolean {
  if (record.type !== 'childList') return true
  // Token streaming changes Text nodes; Lexical owns its editable subtree. Neither
  // requires animation/media discovery, and scanning them would tax every keystroke.
  let structural = false
  for (const node of record.addedNodes) if (node.nodeType === 1) { structural = true; break }
  if (!structural) for (const node of record.removedNodes) if (node.nodeType === 1) { structural = true; break }
  if (!structural) return false
  return !(record.target.nodeType === 1 && (record.target as Element).closest('[contenteditable="true"], [data-lexical-editor="true"]'))
}

/** Keep upstream's batched subscription contract without installing a shared global. */
export function createNativePerformanceDomBus(doc: Document, win: Window) {
  const observation = createPrismDomObserver(doc)
  const subscriptions = new Set<() => void>()
  let disposed = false
  return {
    subscribe(_name: string, receive: (records: MutationRecord[]) => void, options: PerformanceObservationOptions): () => void {
      if (disposed) return () => {}
      let active = true
      let timer: number | undefined
      let queued: MutationRecord[] = []
      const subscription = observation.subscribe([{ target: doc.documentElement, options: options.observeOptions }], records => {
        if (!active) return
        for (const record of records) if (relevant(record)) queued.push(record)
        if (queued.length === 0 || timer !== undefined) return
        timer = win.setTimeout(() => {
          timer = undefined
          const batch = queued; queued = []
          if (active) receive(batch)
        }, options.throttleMs)
      })
      const unsubscribe = () => {
        active = false
        subscription.unsubscribe()
        if (timer !== undefined) win.clearTimeout(timer)
        timer = undefined; queued = []
        subscriptions.delete(unsubscribe)
      }
      subscriptions.add(unsubscribe)
      return unsubscribe
    },
    dispose() {
      disposed = true
      for (const unsubscribe of subscriptions) unsubscribe()
      observation.dispose()
    },
  }
}
