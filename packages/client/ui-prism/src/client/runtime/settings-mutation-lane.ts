/** Plugin-owned settings ordering shared by every mount of the native settings section. */
import type { PrismServiceArea } from './settings-window-sync.ts'
import { PrismServiceSettingsRevisions } from './service-settings-revisions.ts'

/** Plugin-owned revision callbacks shared by every mount of its settings section. */
export interface PrismSettingsRevisionCallbacks {
  captureServiceRevision: PrismServiceSettingsRevisions['capture']
  beginServiceRead: PrismServiceSettingsRevisions['beginRead']
  acceptServiceRead: PrismServiceSettingsRevisions['acceptRead']
  beginServiceWrite: PrismServiceSettingsRevisions['beginWrite']
  commitServiceWrite: PrismServiceSettingsRevisions['commit']
  conflictServiceWrite: PrismServiceSettingsRevisions['conflict']
}

/**
 * Queue one mutation or a callback that starts hydration after earlier mutations settle.
 * Hydration callbacks start their reads without awaiting them, so delayed reads cannot block edits.
 * @param operation - Work receiving the plugin lifetime signal, independent of panel visibility.
 * @param changed - Service settings to invalidate in peer windows after this work settles successfully.
 * @returns Completion of this work, including its reconciliation; failures do not block later work.
 */
export type RunPrismSettingsOperation = (
  operation: (signal: AbortSignal) => void | Promise<void>, changed?: readonly PrismServiceArea[],
) => Promise<void>

/** A single plugin lifetime's mutation ordering and teardown. */
export interface PrismSettingsMutationLane {
  run: RunPrismSettingsOperation
  revisions: PrismSettingsRevisionCallbacks
  /** Abort the active plugin lifetime and prevent queued or future operations from starting. */
  dispose: () => void
}

/**
 * Create a lane beside the plugin's settings store, rather than inside a settings component.
 * Closing a panel leaves accepted writes ordered; plugin disposal aborts their owned HTTP work.
 * @param onChanged - Optional peer invalidation after a mutation and its reconciliation settle.
 * @returns Callbacks for injected operations and plugin teardown.
 */
export function createPrismSettingsMutationLane(onChanged?: (areas: readonly PrismServiceArea[]) => void): PrismSettingsMutationLane {
  const lifetime = new AbortController()
  const revisions = new PrismServiceSettingsRevisions()
  const isDisposed = (): boolean => lifetime.signal.aborted
  let tail = Promise.resolve()
  return {
    revisions: {
      captureServiceRevision: area => revisions.capture(area),
      beginServiceRead: area => revisions.beginRead(area),
      acceptServiceRead: (area, generation, revision, owned) => revisions.acceptRead(area, generation, revision, owned),
      beginServiceWrite: (area, baseline) => revisions.beginWrite(area, baseline),
      commitServiceWrite: (area, revision) => { revisions.commit(area, revision) },
      conflictServiceWrite: (area, revision) => { revisions.conflict(area, revision) },
    },
    run(operation, changed) {
      const task = tail.then(async () => {
        if (isDisposed()) return
        await operation(lifetime.signal)
        if (!isDisposed() && changed !== undefined && changed.length > 0) onChanged?.(changed)
      })
      // Each caller owns its failure report; the ordering barrier must settle after rejection too.
      tail = task.catch(() => {})
      return task
    },
    dispose() { lifetime.abort() },
  }
}
