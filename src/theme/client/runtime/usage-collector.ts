/**
 * Live DSH client usage collector: seeds immediate baseline totals from
 * `connection.api.sessions.list` (`projections.values.{tokenUsage, sessionStats}`),
 * pages `sessions.history` to a complete sequence checkpoint (30 sessions per pass,
 * least-recent-attempt rotation, 90-day cutoff, concurrency 3, `AbortController`),
 * tracks active workspace `cwd` via `ctx.workspaces`, and persists per-session rollups in `localStorage`.
 *
 * Quota telemetry uses an explicit optional `QuotaSnapshotProvider | null`
 * (`null` by default -> honest empty state, zero fabricated quota numbers).
 * Modified 2026-12-12: summary cache freshness, native origin and provider lifetime review;
 * partial projections cannot overwrite prior quantities or imply complete coverage.
 */

import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
import type { ISessions, IWorkspaces, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { HomeStudioStorage } from './home-studio-storage.ts'
export { deriveUsageSubagentSplit } from './native-task-usage.ts'
import {
  buildSummaryFallbackRollup,
  extractUsageFromEvents,
  isPlainObject,
  normalizeWorkspaceCwd,
  type SessionDailyModelRollup,
  type UsageDayBucket,
  type UsageHistoryEntry,
  type UsageModelBucket,
  type UsageQuotaSnapshot,
  type UsageSessionSummary,
  type UsageStepSample,
} from './usage-core.ts'

function isSafeNonNegativeInteger(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}

function sanitizeNum(v: unknown): number {
  return isSafeNonNegativeInteger(v) ? v : 0
}

/** Strict token count matching the native projection contract; malformed values stay unknown. */
function safeTokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** Checked safe-integer sum; overflow or any unknown component stays unavailable. */
function checkedTokenSum(values: readonly number[]): number | null {
  let total = 0
  for (const value of values) {
    total += value
    if (!Number.isSafeInteger(total) || total < 0) return null
  }
  return total
}

function cachedMissingCacheInput(bucket: Record<string, unknown>): number {
  // Older rollups cannot distinguish an omitted count from an explicit zero.
  if (bucket.missingCacheInput !== undefined) return sanitizeNum(bucket.missingCacheInput)
  let total = 0
  for (const value of [bucket.input, bucket.cacheRead, bucket.cacheWrite]) {
    const next = total + sanitizeNum(value)
    // Saturation keeps overflow an explicit incomplete-cache bound instead of
    // emitting an unsafe value or silently turning corruption into a known zero.
    if (!Number.isSafeInteger(next)) return Number.MAX_SAFE_INTEGER
    total = next
  }
  return total
}

/** `localStorage` persistence key for cached per-session rollups. */
export const USAGE_CACHE_STORAGE_KEY = 'dsh:prism:usageRollup:v1'
/** Maximum number of sessions backfilled via `sessions.history` per refresh pass. */
export const MAX_BACKFILL_SESSIONS = 30
/** Maximum age in ms for automatic history backfill (90 days). */
export const BACKFILL_CUTOFF_MS = 90 * 86_400 * 1000
/** Concurrent `sessions.history` request limit. */
export const HISTORY_CONCURRENCY = 3

/** Optional extensible provider for live 5h/weekly quota snapshots. */
export interface QuotaSnapshotProvider {
  fetchSnapshot: (signal?: AbortSignal) => Promise<UsageQuotaSnapshot | null>
}

/** Minimal visibility owner used by the collector; blur and pointer state intentionally do not participate. */
type UsageVisibilityDocument = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>

/** Freshness of the published usage snapshot, independent of browser persistence. */
export type UsageFreshness = 'initial' | 'live' | 'stale' | 'offline'

/** JSON-compatible usage state published through the renderer's framework hooks. */
export interface UsageCollectorSnapshot {
  records: SessionDailyModelRollup[]
  activeCwd: string
  loading: boolean
  quotaLoading: boolean
  quotaSnapshot: UsageQuotaSnapshot | null
  /** Quota freshness; retained snapshots become stale after refresh failures. */
  quotaFreshness?: UsageFreshness | undefined
  /** Last quota fetch failure, kept separate from the retained quota snapshot. */
  quotaError?: string | null | undefined
  lastUpdatedAt: number
  /** Native usage freshness; omitted by legacy snapshot producers. */
  freshness?: UsageFreshness | undefined
  /** Last usage collection failure, kept separate from retained records. */
  error?: string | null | undefined
  /** Browser cache read/write failure; never changes usage freshness. */
  persistenceError?: string | null | undefined
}

interface UsageCacheStore {
  readFull(): Promise<string | null>
  save(records: Iterable<readonly [string, SessionDailyModelRollup]>): void
  close(): void
}

interface UsageCollectorDeps {
  getConnection: () => ConnectionHandle | undefined
  getSessions: () => ISessions | undefined
  getWorkspaces: () => IWorkspaces | undefined
  /** Explicit public Harness scope boundary when the host provides one. */
  getScopeKey?: (() => string | undefined) | undefined
  quotaProvider?: QuotaSnapshotProvider | null | undefined
  storage?: Pick<Storage, 'getItem' | 'setItem'> | undefined
  /** Deterministic browser-cache seam; defaults to the private tiered cache. */
  cache?: UsageCacheStore | undefined
  /** Optional deterministic visibility owner; defaults to the browser document when present. */
  document?: UsageVisibilityDocument | null | undefined
}

function failureMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  if (typeof error === 'string' && error.trim() !== '') return error
  return fallback
}

/** Collects and caches real session token/model usage for the Home Studio Dashboard. */
export class UsageCollector {
  private readonly records = new Map<string, SessionDailyModelRollup>()
  private readonly listeners = new Set<() => void>()
  private readonly verifiedSessions = new Set<string>()
  private readonly historyAttempts = new Map<string, number>()
  private historyAttempt = 0
  private activeCwd = ''
  private loading = false
  private quotaLoading = false
  private quotaSnapshot: UsageQuotaSnapshot | null = null
  private quotaFreshness: UsageFreshness = 'initial'
  private quotaError: string | null = null
  private quotaProvider: QuotaSnapshotProvider | null
  private quotaEpoch = 0
  private quotaPromise: Promise<void> | null = null
  private quotaFailureCount = 0
  private quotaRetryAt = 0
  private lastUpdatedAt = 0
  private freshness: UsageFreshness = 'initial'
  private error: string | null = null
  private persistenceError: string | null = null
  private scopeKey: string | undefined
  private inflightAbort: AbortController | null = null
  private quotaAbort: AbortController | null = null
  private unsubSessions: (() => void) | null = null
  private unsubWorkspaces: (() => void) | null = null
  private destroyed = false
  private enabled = true
  private attached = false
  private refreshPromise: Promise<void> | null = null
  private refreshAgain = false
  private forceRefreshQueued = false
  private hiddenRefreshPending = false
  private hiddenRefreshForce = false
  private hiddenQuotaRefreshPending = false
  private hiddenQuotaRefreshForce = false
  private cachedSnapshot: UsageCollectorSnapshot
  private readonly visibilityDocument: UsageVisibilityDocument | null
  private visibilityListening = false

  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined
  private readonly homeStorage: UsageCacheStore
  private cacheHydrated = false

  /**
   * @param deps - Service getters and optional storage/quota provider overrides.
   */
  constructor(private readonly deps: UsageCollectorDeps) {
    this.visibilityDocument = deps.document === undefined
      ? (typeof document === 'undefined' ? null : document)
      : deps.document
    this.quotaProvider = deps.quotaProvider ?? null
    if (deps.storage !== undefined) {
      this.storage = deps.storage
    } else {
      /* v8 ignore next -- SSR localStorage guard */
      try { this.storage = typeof localStorage === 'undefined' ? undefined : localStorage } catch { this.storage = undefined }
    }
    this.homeStorage = deps.cache ?? new HomeStudioStorage(this.storage, USAGE_CACHE_STORAGE_KEY)
    this.bindVisibility()
    this.loadFromCache()
    this.scopeKey = deps.getScopeKey?.()
    this.syncActiveWorkspace()
    this.cachedSnapshot = this.buildSnapshot()
  }

  /**
   * Subscribe to collector snapshot changes.
   * @param listener - Callback invoked whenever the snapshot changes.
   * @returns Unsubscribe function.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Read the stable immutable snapshot consumed by renderer-bound hooks.
   * @returns Current immutable collector snapshot.
   */
  getSnapshot(): UsageCollectorSnapshot {
    return this.cachedSnapshot
  }

  private buildSnapshot(): UsageCollectorSnapshot {
    return {
      records: [...this.records.values()],
      activeCwd: this.activeCwd,
      loading: this.loading,
      quotaLoading: this.quotaLoading,
      quotaSnapshot: this.quotaSnapshot,
      quotaFreshness: this.quotaFreshness,
      quotaError: this.quotaError,
      lastUpdatedAt: this.lastUpdatedAt,
      freshness: this.freshness,
      error: this.error,
      persistenceError: this.persistenceError,
    }
  }

  /** Attach live subscriptions to `ctx.sessions` and `ctx.workspaces`, then kick off initial refresh. */
  attach(): void {
    /* v8 ignore next -- destroyed guard */
    if (this.destroyed || this.attached) return
    this.enabled = true
    this.attached = true
    const sessions = this.deps.getSessions()
    if (sessions !== undefined && typeof sessions.list.subscribe === 'function') {
      this.unsubSessions = sessions.list.subscribe(() => {
        this.syncActiveWorkspace()
        void this.requestRefresh()
      })
    }
    const workspaces = this.deps.getWorkspaces()
    if (workspaces !== undefined && typeof workspaces.list.subscribe === 'function') {
      this.unsubWorkspaces = workspaces.list.subscribe(() => {
        this.syncActiveWorkspace()
        this.emit()
      })
    }
    this.syncActiveWorkspace()
    if (this.isDocumentHidden()) {
      this.hiddenRefreshPending = true
      if (this.quotaProvider !== null) this.hiddenQuotaRefreshPending = true
    } else {
      void this.refresh()
    }
  }

  /**
   * Pause subscriptions and abort background work when Prism is disabled; resume without duplicating listeners.
   * Cached usage remains available while paused and late responses cannot publish it.
   * @param enabled - Whether Prism may collect live usage.
   */
  setEnabled(enabled: boolean): void {
    if (this.destroyed) return
    if (enabled) {
      this.attach()
      return
    }
    if (!this.enabled) return
    this.enabled = false
    this.attached = false
    this.inflightAbort?.abort()
    this.inflightAbort = null
    this.fenceQuota(false)
    if (this.quotaSnapshot !== null) this.quotaFreshness = 'stale'
    this.refreshPromise = null
    this.refreshAgain = false
    this.forceRefreshQueued = false
    this.hiddenRefreshPending = false
    this.hiddenRefreshForce = false
    this.hiddenQuotaRefreshPending = false
    this.hiddenQuotaRefreshForce = false
    this.unsubSessions?.()
    this.unsubSessions = null
    this.unsubWorkspaces?.()
    this.unsubWorkspaces = null
    this.loading = false
    this.quotaLoading = false
    this.emit()
  }

  /** Revalidate cached prefixes after the native connection establishes a new host baseline. */
  resetHistory(): void {
    if (this.destroyed) return
    this.verifiedSessions.clear()
    this.inflightAbort?.abort()
    this.inflightAbort = null
    this.refreshPromise = null
    this.refreshAgain = false
    this.forceRefreshQueued = false
    this.loading = false
    this.freshness = this.records.size > 0 || this.lastUpdatedAt > 0 ? 'stale' : 'initial'
    this.error = null
    this.emit()
    if (this.enabled && this.attached) void this.requestRefresh()
  }

  /**
   * Register or clear an optional live quota snapshot provider.
   * @param provider - Quota snapshot provider, or `null` to clear.
   */
  setQuotaProvider(provider: QuotaSnapshotProvider | null): void {
    if (this.destroyed || this.quotaProvider === provider) return
    this.quotaProvider = provider
    this.fenceQuota(true)
    if (provider === null) {
      this.hiddenQuotaRefreshPending = false
      this.hiddenQuotaRefreshForce = false
    }
    this.emit()
  }

  /**
   * Refresh live quota snapshot via optional provider (if configured).
   * Manual refreshes force immediately; existing snapshots and errors survive failures.
   * @param force - When `false`, respects failure backoff from a prior provider error.
   */
  refreshQuotas(force = true): Promise<void> {
    if (this.destroyed || !this.enabled || this.quotaProvider === null) {
      this.quotaLoading = false
      this.quotaAbort?.abort()
      this.quotaAbort = null
      this.quotaPromise = null
      this.quotaEpoch += 1
      this.quotaFailureCount = 0
      this.quotaRetryAt = 0
      if (this.quotaProvider === null && !this.destroyed) {
        this.quotaSnapshot = null
        this.quotaFreshness = 'initial'
        this.quotaError = null
      } else if (this.quotaSnapshot !== null) {
        this.quotaFreshness = 'stale'
      }
      if (!this.destroyed) this.emit()
      return Promise.resolve()
    }
    if (this.isDocumentHidden()) {
      this.suspendHiddenPage()
      this.hiddenQuotaRefreshForce ||= force
      return Promise.resolve()
    }
    const currentScope = this.deps.getScopeKey?.()
    if (currentScope !== this.scopeKey) this.applyScopeChange(currentScope)
    if (this.quotaPromise !== null) return this.quotaPromise
    if (!force && this.quotaRetryAt > Date.now()) return Promise.resolve()

    const quotaAbort = new AbortController()
    const epoch = ++this.quotaEpoch
    const provider = this.quotaProvider
    const scopeAtRequest = this.scopeKey
    this.quotaAbort = quotaAbort
    const isQuotaStopped = (): boolean =>
      this.destroyed
      || !this.enabled
      || quotaAbort.signal.aborted
      || this.quotaAbort !== quotaAbort
      || this.quotaEpoch !== epoch
      || this.quotaProvider !== provider
    const isSameScope = (): boolean =>
      this.scopeKey === scopeAtRequest && this.deps.getScopeKey?.() === scopeAtRequest
    const settled = Promise.withResolvers<void>()
    this.quotaPromise = settled.promise
    this.quotaLoading = true
    this.emit()

    void (async () => {
      try {
        if (isQuotaStopped()) return
        const snap = await provider.fetchSnapshot(quotaAbort.signal)
        if (!isQuotaStopped() && isSameScope()) {
          this.quotaSnapshot = snap
          this.quotaFreshness = 'live'
          this.quotaError = null
          this.quotaFailureCount = 0
          this.quotaRetryAt = 0
        }
      } catch (error) {
        if (!isQuotaStopped() && isSameScope()) {
          // Keep the last usable snapshot and its updatedAt across transient failures.
          this.quotaFreshness = this.quotaSnapshot !== null ? 'stale' : 'offline'
          this.quotaError = failureMessage(error, 'Quota collection failed')
          this.quotaFailureCount = Math.min(this.quotaFailureCount + 1, 5)
          this.quotaRetryAt = Date.now() + Math.min(60_000, 5_000 * (2 ** (this.quotaFailureCount - 1)))
        }
      } finally {
        const sameScope = isSameScope()
        if (!this.destroyed && this.quotaAbort === quotaAbort && this.quotaEpoch === epoch) {
          this.quotaAbort = null
          this.quotaLoading = false
          if (!sameScope) {
            // The scope changed while this request was pending and no collector pass fenced it yet.
            this.quotaEpoch += 1
            this.quotaSnapshot = null
            this.quotaFreshness = 'initial'
            this.quotaError = null
            this.quotaFailureCount = 0
            this.quotaRetryAt = 0
          }
          this.emit()
        }
        settled.resolve()
      }
    })()
    const clearPending = (): void => {
      if (this.quotaPromise === settled.promise) this.quotaPromise = null
    }
    void settled.promise.then(clearPending, clearPending)
    return settled.promise
  }

  private isDisposed(): boolean {
    return this.destroyed
  }

  private isDocumentHidden(): boolean {
    return this.visibilityDocument?.hidden === true
  }

  private bindVisibility(): void {
    if (this.visibilityDocument === null || this.visibilityListening) return
    this.visibilityDocument.addEventListener('visibilitychange', this.onVisibilityChange)
    this.visibilityListening = true
  }

  private unbindVisibility(): void {
    if (this.visibilityDocument === null || !this.visibilityListening) return
    this.visibilityDocument.removeEventListener('visibilitychange', this.onVisibilityChange)
    this.visibilityListening = false
  }

  private readonly onVisibilityChange = (): void => {
    if (this.destroyed || !this.enabled) return
    if (this.isDocumentHidden()) {
      this.suspendHiddenPage()
      return
    }
    if (!this.hiddenRefreshPending && !this.hiddenQuotaRefreshPending) return

    const refreshPending = this.hiddenRefreshPending
    const refreshForce = this.hiddenRefreshForce
    const quotaPending = this.hiddenQuotaRefreshPending
    const quotaForce = this.hiddenQuotaRefreshForce
    this.hiddenRefreshPending = false
    this.hiddenRefreshForce = false
    this.hiddenQuotaRefreshPending = false
    this.hiddenQuotaRefreshForce = false
    if (refreshPending) void this.refresh(refreshForce)
    if (quotaPending && this.quotaProvider !== null) void this.refreshQuotas(quotaForce)
  }

  private suspendHiddenPage(): void {
    this.hiddenRefreshPending = true
    const refreshInFlight = this.refreshPromise !== null || this.inflightAbort !== null
    this.inflightAbort?.abort()
    this.inflightAbort = null
    this.refreshPromise = null
    this.refreshAgain = false
    this.forceRefreshQueued = false
    this.loading = false

    let quotaInFlight = false
    if (this.quotaProvider !== null) {
      this.hiddenQuotaRefreshPending = true
      quotaInFlight = this.quotaPromise !== null || this.quotaAbort !== null
      this.fenceQuota(false)
      if (quotaInFlight && this.quotaSnapshot !== null) this.quotaFreshness = 'stale'
    }
    if (refreshInFlight || quotaInFlight) this.emit()
  }

  private requestRefresh(force = false): Promise<void> | undefined {
    if (this.destroyed || !this.enabled) return undefined
    if (this.isDocumentHidden()) {
      this.suspendHiddenPage()
      if (force) this.hiddenRefreshForce = true
      return undefined
    }
    if (this.refreshPromise !== null) {
      this.refreshAgain = true
      if (force) this.forceRefreshQueued = true
      return this.refreshPromise
    }
    return this.refresh(force)
  }

  private fenceQuota(clearSnapshot: boolean): void {
    this.quotaEpoch += 1
    this.quotaAbort?.abort()
    this.quotaAbort = null
    this.quotaPromise = null
    this.quotaLoading = false
    this.quotaFailureCount = 0
    this.quotaRetryAt = 0
    if (clearSnapshot) {
      this.quotaSnapshot = null
      this.quotaFreshness = 'initial'
      this.quotaError = null
    }
  }

  private applyScopeChange(scopeKey: string | undefined): void {
    this.scopeKey = scopeKey
    this.inflightAbort?.abort()
    this.inflightAbort = null
    this.fenceQuota(true)
    this.refreshPromise = null
    this.refreshAgain = false
    this.forceRefreshQueued = false
    this.records.clear()
    this.verifiedSessions.clear()
    this.historyAttempts.clear()
    this.loading = false
    this.lastUpdatedAt = 0
    this.freshness = 'initial'
    this.error = null
    this.emit()
  }

  /**
   * Refresh usage records using native projection progress and complete, incremental history pages.
   * @param force - When `true`, queues a fresh pass after any current pass completes.
   */
  async refresh(force = false): Promise<void> {
    if (this.destroyed || !this.enabled) return
    const scopeKey = this.deps.getScopeKey?.()
    if (scopeKey !== this.scopeKey) this.applyScopeChange(scopeKey)
    if (this.isDocumentHidden()) {
      this.suspendHiddenPage()
      if (force) this.hiddenRefreshForce = true
      return
    }
    if (this.refreshPromise !== null) {
      if (force) {
        this.refreshAgain = true
        this.forceRefreshQueued = true
      }
      return this.refreshPromise
    }
    this.refreshAgain = false
    this.forceRefreshQueued = false

    const run = async (): Promise<void> => {
      this.inflightAbort?.abort()
      const abort = new AbortController()
      const isStopped = (): boolean => this.destroyed || abort.signal.aborted
      const runScopeKey = this.deps.getScopeKey?.()
      const isSameScope = (): boolean => this.deps.getScopeKey?.() === runScopeKey
      const isCurrent = (): boolean => !isStopped() && isSameScope()
      this.inflightAbort = abort
      this.loading = true
      this.emit()

      try {
        if (!this.cacheHydrated) {
          try {
            const full = await this.homeStorage.readFull()
            if (!isCurrent()) return
            if (full !== null) this.loadFromCache(full)
            this.cacheHydrated = true
            this.emit()
          } catch (error) {
            if (!isCurrent()) return
            this.cacheHydrated = true
            this.persistenceError = failureMessage(error, 'Usage cache could not be read')
            this.emit()
          }
        }
        const conn = this.deps.getConnection()
        if (!isCurrent()) return
        if (conn === undefined || typeof conn.api.sessions.list !== 'function') {
          throw new Error('Usage connection unavailable')
        }
        const listRes = await conn.api.sessions.list({}, abort.signal)
        /* v8 ignore next -- aborted/destroyed guard */
        if (!isCurrent()) return
        const rawResp = listRes as { result?: { ok?: boolean; value?: { items?: UsageSessionSummary[] } } } | undefined
        if (rawResp?.result?.ok !== true || !Array.isArray(rawResp.result.value?.items)) {
          throw new Error('Usage list unavailable')
        }
        const items = rawResp.result.value.items

        const nowMs = Date.now()
        const cutoffMs = nowMs - BACKFILL_CUTOFF_MS
        const needBackfill: UsageSessionSummary[] = []

        for (const item of items) {
          if (item.blank) {
            this.records.delete(item.sessionId)
            continue
          }
          const cached = this.records.get(item.sessionId)
          const seed = buildSummaryFallbackRollup(item)
          if (cached === undefined || (cached.historySeq === undefined && !cached.hasModelDetail)) {
            const usage = item.projections?.values?.tokenUsage
            const fields = [usage?.uncachedInputTokens, usage?.outputTokens, usage?.cacheReadTokens, usage?.cacheWriteTokens]
            const known = fields.map(safeTokenCount).filter((value): value is number => value !== null)
            const tokens = known.length > 0 ? checkedTokenSum(known) : null
            const complete = tokens !== null && known.length === fields.length && usage?.cacheReadIncomplete !== true
            if (seed !== null && (cached === undefined || complete)) this.records.set(item.sessionId, seed)
            // Only a fully reported zero can retire a prior baseline.
            else if (complete && tokens === 0) this.records.delete(item.sessionId)
            else if (cached !== undefined) {
              // Preserve the prior snapshot's quantities/date. Track this partial
              // observation separately; never join fields from different snapshots.
              this.records.set(item.sessionId, { ...cached, usageObservation: { tokens, complete: false } })
            }
          }
          const sequence = item.projections?.asOfSeq
          const stale = !this.verifiedSessions.has(item.sessionId) || cached?.historySeq === undefined || sequence === undefined
            || sequence !== cached.historySeq || item.updatedAt > cached.updatedAt
          if (stale && item.updatedAt >= cutoffMs) {
            needBackfill.push(item)
          }
        }

        const eligibleIds = new Set(needBackfill.map(item => item.sessionId))
        for (const id of this.historyAttempts.keys()) {
          if (!eligibleIds.has(id)) this.historyAttempts.delete(id)
        }
        // Cold list watermarks and failed histories must not monopolize the bounded queue.
        needBackfill.sort((a, b) => (this.historyAttempts.get(a.sessionId) ?? 0)
          - (this.historyAttempts.get(b.sessionId) ?? 0) || b.updatedAt - a.updatedAt)
        const queue = needBackfill.slice(0, MAX_BACKFILL_SESSIONS)
        this.emit()

        let cursor = 0
        const worker = async (): Promise<void> => {
          while (cursor < queue.length && isCurrent()) {
            const summary = queue[cursor]
            cursor += 1
            /* v8 ignore next -- loop bounds guarantee summary exists */
            if (summary === undefined) continue
            this.historyAttempts.set(summary.sessionId, ++this.historyAttempt)
            try {
              const rollup = await this.readSessionUsage(conn, summary, abort.signal)
              if (isCurrent() && rollup !== undefined) {
                this.records.set(summary.sessionId, rollup)
                this.verifiedSessions.add(summary.sessionId)
              }
            } catch {
              // Keep summary baseline rollup when individual history fetch fails.
            }
          }
        }

        const workerCount = Math.min(HISTORY_CONCURRENCY, queue.length)
        if (workerCount > 0) {
          await Promise.all(Array.from({ length: workerCount }, () => worker()))
        }
        /* v8 ignore next -- aborted/destroyed guard */
        if (!isCurrent()) return

        this.lastUpdatedAt = Date.now()
        this.freshness = 'live'
        this.error = null
        try {
          this.saveToCache()
          this.persistenceError = null
        } catch (error) {
          this.persistenceError = failureMessage(error, 'Usage cache could not be saved')
        }
      } catch (error) {
        // Keep the last usable snapshot and report why revalidation did not complete.
        if (!isStopped() && isSameScope()) {
          this.freshness = 'offline'
          this.error = failureMessage(error, 'Usage collection failed')
        }
      } finally {
        if (!this.isDisposed() && this.inflightAbort === abort) {
          this.inflightAbort = null
          const currentScope = this.deps.getScopeKey?.()
          if (currentScope !== runScopeKey) {
            this.scopeKey = currentScope
            this.records.clear()
            this.verifiedSessions.clear()
            this.historyAttempts.clear()
            this.lastUpdatedAt = 0
            this.freshness = 'initial'
            this.error = null
          }
          this.loading = false
          this.emit()
        }
      }
    }

    const settled = Promise.withResolvers<void>()
    this.refreshPromise = settled.promise
    void run().then(settled.resolve, settled.reject)
    const promise = settled.promise
    void promise.finally(() => {
      if (this.refreshPromise === promise) {
        this.refreshPromise = null
        if (this.refreshAgain && this.enabled && !this.destroyed) {
          const queuedForce = this.forceRefreshQueued
          this.refreshAgain = false
          this.forceRefreshQueued = false
          if (this.isDocumentHidden()) {
            this.hiddenRefreshPending = true
            this.hiddenRefreshForce ||= queuedForce
          } else {
            void this.refresh(queuedForce)
          }
        } else {
          this.forceRefreshQueued = false
        }
      }
    })
    return promise
  }

  /** Read every missing history page before replacing a baseline or advancing its complete-history sequence. */
  private async readSessionUsage(
    conn: ConnectionHandle,
    summary: UsageSessionSummary,
    signal: AbortSignal,
  ): Promise<SessionDailyModelRollup | undefined> {
    const previous = this.records.get(summary.sessionId)
    let checkpoint = this.verifiedSessions.has(summary.sessionId) ? previous?.historySeq : undefined
    let base = checkpoint === undefined ? undefined : previous
    const pages: UsageHistoryEntry[][] = []
    let beforeSeq: number | undefined
    let historySeq = -1
    const isStopped = (): boolean => signal.aborted || this.destroyed
    while (!isStopped()) {
      const histRes = await conn.api.sessions.history({
        sessionId: summary.sessionId as SessionId, maxMessages: 200,
        ...beforeSeq === undefined ? {} : { beforeSeq },
      }, signal)
      if (isStopped()) return undefined
      const parsed = histRes as { result?: { ok?: boolean; value?: { events?: UsageHistoryEntry[]; hasMore?: boolean } } }
      const page = parsed.result?.ok === true ? parsed.result.value : undefined
      if (!Array.isArray(page?.events)) return undefined
      let oldest = Infinity
      for (const { event } of page.events) {
        oldest = Math.min(oldest, event.seq)
        if (beforeSeq === undefined) historySeq = Math.max(historySeq, event.seq)
      }
      if (beforeSeq === undefined && checkpoint !== undefined && historySeq < checkpoint) {
        checkpoint = undefined
        base = undefined
      }
      // Refuse a non-advancing wire page instead of looping or publishing a truncated session.
      if (page.hasMore === true && (!Number.isFinite(oldest) || (beforeSeq !== undefined && oldest >= beforeSeq))) return undefined
      // Retain usage and route records only; conversation text and request prompts are not needed.
      pages.push(page.events.filter(({ event }) => (checkpoint === undefined || event.seq > checkpoint)
        && (event.type === 'request/context' || event.type === 'request/header'
          || event.type === 'assistant/message' || (event.type === 'assistant/chunk'
          && isPlainObject(event.data?.chunk) && event.data.chunk.type === 'usage')))
        .map(({ event }) => {
          const header = event.data?.header
          const config = isPlainObject(header) ? header.config : undefined
          return { event: { type: event.type, seq: event.seq, time: event.time,
            data: event.type === 'request/header' ? { header: { config: { model: isPlainObject(config) ? config.model : undefined } } }
              : event.type === 'request/context' ? { model: event.data?.model }
                : { turn: event.data?.turn, step: event.data?.step, usage: event.data?.usage, chunk: event.data?.chunk,
                  message: isPlainObject(event.data?.message) ? { source: event.data.message.source } : undefined },
          } }
        }))
      if (page.hasMore !== true || (checkpoint !== undefined && oldest <= checkpoint)) {
        const rollup = extractUsageFromEvents(summary.sessionId, summary.cwd, summary.updatedAt,
          pages.reverse().flat(), summary.origin === 'subagent',
          summary.parentSessionId ?? '', base)
        return { ...rollup, historySeq, historyVersion: 3 }
      }
      beforeSeq = oldest
    }
    return undefined
  }

  /** Abort in-flight requests and detach subscriptions. */
  destroy(): void {
    this.setEnabled(false)
    this.destroyed = true
    this.unbindVisibility()
    this.homeStorage.close()
    this.listeners.clear()
  }

  /** Alias matching the lifecycle vocabulary used by native hosts. */
  dispose(): void {
    this.destroy()
  }

  private syncActiveWorkspace(): void {
    const sessions = this.deps.getSessions()
    const workspaces = this.deps.getWorkspaces()
    const sessionList = sessions?.list.getSnapshot()
    const currentId = sessionList?.current
    if (currentId !== undefined && sessionList !== undefined) {
      const selectedRow = sessionList.byId[currentId]
      if (selectedRow?.cwd !== undefined) {
        this.activeCwd = normalizeWorkspaceCwd(selectedRow.cwd)
        return
      }
    }

    const wsState = workspaces?.list.getSnapshot()
    if (wsState !== undefined) {
      const recentId = wsState.recentWorkspaceId ?? wsState.items[0]?.workspaceId
      const ws = wsState.items.find(item => item.workspaceId === recentId) ?? wsState.items[0]
      if (ws?.path !== undefined) {
        this.activeCwd = normalizeWorkspaceCwd(ws.path)
        return
      }
    }
    this.activeCwd = ''
  }

  private loadFromCache(full?: string): void {
    try {
      let raw: string | null
      if (full !== undefined) raw = full
      else {
        if (this.storage === undefined) return
        raw = this.storage.getItem(USAGE_CACHE_STORAGE_KEY)
      }
      if (raw === null || raw === '') return
      const parsed: unknown = JSON.parse(raw)
      if (!isPlainObject(parsed)) return
      let restored = false
      for (const [id, rec] of Object.entries(parsed)) {
        if (id === '') continue
        if (!isPlainObject(rec) || !isPlainObject(rec.days)) continue
        // A cache entry may omit its legacy identity, but a declared one must
        // match its map key so corrupt data cannot be re-keyed under another Session.
        if (rec.sessionId !== undefined && rec.sessionId !== id) continue
        const cleanDays: Record<string, UsageDayBucket> = Object.create(null)
        for (const [dk, rawDay] of Object.entries(rec.days)) {
          if (!isPlainObject(rawDay)) continue
          const rawHours = Array.isArray(rawDay.hours) ? rawDay.hours : null
          const hours = rawHours !== null
            ? Array.from({ length: 24 }, (_, h) => sanitizeNum(rawHours[h]))
            : new Array<number>(24).fill(0)
          const models: Record<string, UsageModelBucket> = Object.create(null)
          if (isPlainObject(rawDay.models)) {
            for (const [mk, rawModel] of Object.entries(rawDay.models)) {
              if (!isPlainObject(rawModel)) continue
              models[mk] = {
                input: sanitizeNum(rawModel.input),
                output: sanitizeNum(rawModel.output),
                cacheRead: sanitizeNum(rawModel.cacheRead),
                cacheWrite: sanitizeNum(rawModel.cacheWrite),
                missingCacheInput: cachedMissingCacheInput(rawModel),
                total: sanitizeNum(rawModel.total),
                calls: sanitizeNum(rawModel.calls),
              }
            }
          }
          const partial = sanitizeNum(rawDay.partial)
          cleanDays[dk] = {
            calls: sanitizeNum(rawDay.calls),
            input: sanitizeNum(rawDay.input),
            output: sanitizeNum(rawDay.output),
            cacheRead: sanitizeNum(rawDay.cacheRead),
            cacheWrite: sanitizeNum(rawDay.cacheWrite),
            missingCacheInput: cachedMissingCacheInput(rawDay),
            ...partial > 0 ? { partial } : {},
            total: sanitizeNum(rawDay.total),
            hours,
            models,
          }
        }
        const sessionId = id
        const tail = rec.lastUsage
        const validTail = isPlainObject(tail) && typeof tail.model === 'string'
          && isSafeNonNegativeInteger(tail.time) && tail.time > 0
          && [tail.turn, tail.step].every(value => value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0))
          && [tail.input, tail.output, tail.cacheRead, tail.cacheWrite, tail.missingCacheInput].every(isSafeNonNegativeInteger)
          && (tail.partial === undefined || isSafeNonNegativeInteger(tail.partial))
        const complete = rec.historyVersion === 3 && (tail === undefined || validTail)
        this.records.set(sessionId, {
          sessionId,
          updatedAt: sanitizeNum(rec.updatedAt),
          cwd: typeof rec.cwd === 'string' ? rec.cwd : '',
          subagent: rec.subagent === true,
          parentSessionId: typeof rec.parentSessionId === 'string' ? rec.parentSessionId : '',
          calls: sanitizeNum(rec.calls),
          hasModelDetail: rec.hasModelDetail === true,
          ...isPlainObject(rec.usageObservation) && (rec.usageObservation.tokens === null
            || isSafeNonNegativeInteger(rec.usageObservation.tokens))
            ? { usageObservation: { tokens: rec.usageObservation.tokens as number | null,
              complete: rec.usageObservation.tokens !== null && rec.usageObservation.complete === true } } : {},
          ...complete && typeof rec.historySeq === 'number' && Number.isSafeInteger(rec.historySeq) && rec.historySeq >= -1
            ? { historySeq: rec.historySeq, historyVersion: 3 as const,
              ...typeof rec.historyModel === 'string' ? { historyModel: rec.historyModel } : {},
              ...validTail ? { lastUsage: tail as unknown as UsageStepSample } : {} } : {},
          days: cleanDays,
        })
        restored = true
      }
      if (restored && this.freshness === 'initial') this.freshness = 'stale'
    } catch {
      // Ignore corrupt cache entries.
    }
  }

  private saveToCache(): void {
    this.homeStorage.save(this.records)
  }

  private emit(): void {
    this.cachedSnapshot = this.buildSnapshot()
    for (const listener of this.listeners) {
      listener()
    }
  }
}
