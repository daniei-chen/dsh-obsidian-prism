/** Load optional code through Harness's revisioned package-chunk carrier, including desktop IPC. */
import assets from 'prism:deferred-assets'

declare const __prismRequire: ((specifier: string) => unknown) & { async(reference: string): Promise<unknown> }
const pending = new Map<string, Promise<unknown>>()

/** Return one memoized optional factory; failures may be retried after the next explicit activation. */
export function loadDeferredFactory(id: string): Promise<unknown> {
  const name = id.slice(id.lastIndexOf('/') + 1)
  const path = assets[name]
  if (typeof path !== 'string') return Promise.reject(new Error(`Unknown Prism optional factory: ${name}`))
  const cached = pending.get(name)
  if (cached) return cached
  const load = __prismRequire.async(path)
  pending.set(name, load)
  void load.catch(() => { if (pending.get(name) === load) pending.delete(name) })
  return load
}
