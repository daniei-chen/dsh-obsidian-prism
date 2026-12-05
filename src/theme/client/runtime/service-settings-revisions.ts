/** Plugin-owned revision ordering and confirmed local writes across settings remounts. */
import type { PrismServiceArea } from './settings-window-sync.ts'

interface ServiceRevision {
  current: string
  generation: number
  source: number
}

/** A user gesture's revision and the observed peer-update generation. */
export interface PrismServiceRevisionBaseline {
  revision: string
  source: number
}

/**
 * Track committed revisions without rebasing an old draft onto another window's save.
 * Only confirmed local writes advance their own queued successors automatically.
 */
export class PrismServiceSettingsRevisions {
  private readonly services: Record<PrismServiceArea, ServiceRevision> = {
    thought: { current: '', generation: 0, source: 0 },
    suggester: { current: '', generation: 0, source: 0 },
    wallpaper: { current: '', generation: 0, source: 0 },
  }

  /**
   * Capture a precondition that only subsequent acknowledged local writes may advance.
   * @param area - Service owning the gesture or first draft edit.
   * @returns The observed revision (empty before hydration) and its peer-update generation.
   */
  capture(area: PrismServiceArea): PrismServiceRevisionBaseline {
    const service = this.services[area]
    return { revision: service.current, source: service.source }
  }

  /**
   * Start a read that newer reads and writes may supersede.
   * @param area - Service being read.
   * @returns A generation to compare before publishing its response.
   */
  beginRead(area: PrismServiceArea): number { return ++this.services[area].generation }

  /**
   * Accept only the newest unsuperseded read, retiring local succession on a peer change.
   * @param area - Service being read.
   * @param generation - Generation captured before the request.
   * @param revision - Revision supplied by the authoritative response.
   * @param owned - A matching Host mutation receipt proves this read confirms the caller's uncertain save.
   * @returns Whether this read may publish its revision; callers separately protect individual draft fields.
   */
  acceptRead(area: PrismServiceArea, generation: number, revision: string | undefined, owned = false): boolean {
    const service = this.services[area]
    if (generation !== service.generation) return false
    if (revision !== undefined && revision !== service.current) {
      const initialized = service.current !== ''
      service.current = revision
      if (!owned && initialized) service.source++
    }
    return true
  }

  /**
   * Supersede older reads and advance a captured draft only through acknowledged local writes.
   * @param area - Mutated service.
   * @param baseline - Revision captured by the user gesture, never by a later peer refresh.
   * @returns The expected revision to send with this mutation.
   */
  beginWrite(area: PrismServiceArea, baseline: PrismServiceRevisionBaseline): string {
    const service = this.services[area]
    service.generation++
    return baseline.source === service.source ? service.current : baseline.revision
  }

  /**
   * Publish a successful write and allow queued local edits to follow its committed revision.
   * @param area - Mutated service.
   * @param revision - Committed response revision.
   */
  commit(area: PrismServiceArea, revision: string | undefined): void {
    if (revision === undefined) return
    const service = this.services[area]
    service.generation++
    service.current = revision
  }

  /**
   * Reconcile an explicit conflict without treating the rejected mutation as a local success.
   * @param area - Service that rejected the write.
   * @param revision - Current authoritative response revision for a subsequent explicit retry.
   */
  conflict(area: PrismServiceArea, revision: string | undefined): void {
    const service = this.services[area]
    service.generation++
    service.source++
    if (revision !== undefined) service.current = revision
  }
}
