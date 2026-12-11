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
  for (const nodes of [record.addedNodes, record.removedNodes]) {
    for (const node of nodes) if (node.nodeType === 1) return true
  }
  return false
}

/** Keep upstream's batched subscription contract without installing a shared global. */
export function createNativePerformanceDomBus(doc: Document, isStreaming: () => boolean) {
  const observation = createPrismDomObserver(doc, undefined, { isStreaming })
  return {
    subscribe(_name: string, receive: (records: MutationRecord[]) => void, options: PerformanceObservationOptions): () => void {
      return observation.subscribe([{ target: doc.documentElement, options: options.observeOptions }],
        records => receive([...records]), {
          throttleMs: options.throttleMs,
          ignoreEditorChildList: true,
          filter: relevant,
        }).unsubscribe
    },
    dispose: observation.dispose,
  }
}
