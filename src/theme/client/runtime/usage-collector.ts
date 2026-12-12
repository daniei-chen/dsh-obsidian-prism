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

function sanitizeNum(v: unknown): number {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : 0
  return Number.isFinite(n) && n > 0 ? n : 0
}

function cachedMissingCacheInput(bucket: Record<string, unknown>): number {
  // Older rollups cannot distinguish an omitted count from an explicit zero.
  return bucket.missingCacheInput === undefined
    ? sanitizeNum(bucket.input) + sanitizeNum(bucket.cacheRead) + sanitizeNum(bucket.cacheWrite)
    : sanitizeNum(bucket.missingCacheInput)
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

/** JSON-compatible usage state published through the renderer's framework hooks. */
export interface UsageCollectorSnapshot {
  records: SessionDailyModelRollup[]
  activeCwd: string
  loading: boolean
  quotaLoading: boolean
  quotaSnapshot: UsageQuotaSnapshot | null
  lastUpdatedAt: number
}

interface UsageCollectorDeps {
  getConnection: () => ConnectionHandle | undefined
  getSessions: () => ISessions | undefined
  getWorkspaces: () => IWorkspaces | undefined
  quotaProvider?: QuotaSnapshotProvider | null | undefined
  storage?: Pick<Storage, 'getItem' | 'setItem'> | undefined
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
  private quotaProvider: QuotaSnapshotProvider | null
  private lastUpdatedAt = 0
  private inflightAbort: AbortController | null = null
  private quotaAbort: AbortController | null = null
  private unsubSessions: (() => void) | null = null
  private unsubWorkspaces: (() => void) | null = null
  private destroyed = false
  private enabled = true
  private attached = false
  private refreshPromise: Promise<void> | null = null
  private refreshAgain = false
  private cachedSnapshot: UsageCollectorSnapshot

  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined
  private readonly homeStorage: HomeStudioStorage
  private cacheHydrated = false

  /**
   * @param deps - Service getters and optional storage/quota provider overrides.
   */
  constructor(private readonly deps: UsageCollectorDeps) {
    this.quotaProvider = deps.quotaProvider ?? null
    if (deps.storage !== undefined) {
      this.storage = deps.storage
    } else {
      /* v8 ignore next -- SSR localStorage guard */
      try { this.storage = typeof localStorage === 'undefined' ? undefined : localStorage } catch { this.storage = undefined }
    }
    this.homeStorage = new HomeStudioStorage(this.storage, USAGE_CACHE_STORAGE_KEY)
    this.loadFromCache()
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
      lastUpdatedAt: this.lastUpdatedAt,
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
        if (this.refreshPromise !== null) this.refreshAgain = true
        else void this.refresh()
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
    void this.refresh()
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
    this.quotaAbort?.abort()
    this.quotaAbort = null
    this.refreshPromise = null
    this.refreshAgain = false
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
    this.loading = false
    this.emit()
    if (this.enabled && this.attached) void this.refresh()
  }

  /**
   * Register or clear an optional live quota snapshot provider.
   * @param provider - Quota snapshot provider, or `null` to clear.
   */
  setQuotaProvider(provider: QuotaSnapshotProvider | null): void {
    if (this.destroyed || this.quotaProvider === provider) return
    this.quotaProvider = provider
    this.quotaAbort?.abort()
    this.quotaAbort = null
    this.quotaLoading = false
    this.quotaSnapshot = null
    this.emit()
  }

  /** Refresh live quota snapshot via optional provider (if configured). */
  async refreshQuotas(): Promise<void> {
    this.quotaAbort?.abort()
    this.quotaAbort = null
    if (this.destroyed || !this.enabled || this.quotaProvider === null) {
      this.quotaSnapshot = null
      this.quotaLoading = false
      this.emit()
      return
    }
    const quotaAbort = new AbortController()
    this.quotaAbort = quotaAbort
    const isQuotaStopped = (): boolean =>
      this.destroyed || quotaAbort.signal.aborted || this.quotaAbort !== quotaAbort
    this.quotaLoading = true
    this.emit()
    try {
      const snap = await this.quotaProvider.fetchSnapshot(quotaAbort.signal)
      if (!isQuotaStopped()) {
        this.quotaSnapshot = snap
      }
    } catch {
      if (!isQuotaStopped()) {
        this.quotaSnapshot = null
      }
    } finally {
      if (!this.isDisposed() && this.quotaAbort === quotaAbort) {
        this.quotaAbort = null
        this.quotaLoading = false
        this.emit()
      }
    }
  }

  private isDisposed(): boolean {
    return this.destroyed
  }

  /**
   * Refresh usage records using native projection progress and complete, incremental history pages.
   * @param force - When `true`, aborts any in-flight refresh and starts a fresh pass.
   */
  async refresh(force = false): Promise<void> {
    if (this.destroyed || !this.enabled) return
    if (this.refreshPromise !== null && !force) {
      return this.refreshPromise
    }
    this.refreshAgain = false

    const run = async (): Promise<void> => {
      this.inflightAbort?.abort()
      const abort = new AbortController()
      const isStopped = (): boolean => this.destroyed || abort.signal.aborted
      this.inflightAbort = abort
      this.loading = true
      this.emit()

      try {
        if (!this.cacheHydrated) {
          const full = await this.homeStorage.readFull()
          if (isStopped()) return
          if (full !== null) this.loadFromCache(full)
          this.cacheHydrated = true
          this.emit()
        }
        const conn = this.deps.getConnection()
        if (conn === undefined || typeof conn.api.sessions.list !== 'function') return
        const listRes = await conn.api.sessions.list({}, abort.signal)
        /* v8 ignore next -- aborted/destroyed guard */
        if (isStopped()) return
        const rawResp = listRes as { result?: { ok?: boolean; value?: { items?: UsageSessionSummary[] } } } | undefined
        if (rawResp?.result?.ok !== true || !Array.isArray(rawResp.result.value?.items)) return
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
            const known = fields.filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
            const sum = known.reduce((total, value) => total + value, 0)
            const tokens = known.length > 0 && Number.isFinite(sum) ? sum : null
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
          while (cursor < queue.length && !isStopped()) {
            const summary = queue[cursor]
            cursor += 1
            /* v8 ignore next -- loop bounds guarantee summary exists */
            if (summary === undefined) continue
            this.historyAttempts.set(summary.sessionId, ++this.historyAttempt)
            try {
              const rollup = await this.readSessionUsage(conn, summary, abort.signal)
              if (!isStopped() && rollup !== undefined) {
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
        if (isStopped()) return

        this.lastUpdatedAt = Date.now()
        this.saveToCache()
      } catch {
        // Offline / disconnected RPC leaves cached or empty honest state intact.
      } finally {
        if (!this.isDisposed() && this.inflightAbort === abort) {
          this.inflightAbort = null
          this.loading = false
          this.emit()
        }
      }
    }

    const promise = run().finally(() => {
      if (this.refreshPromise === promise) {
        this.refreshPromise = null
        if (this.refreshAgain && this.enabled && !this.destroyed) void this.refresh()
      }
    })
    this.refreshPromise = promise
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
    this.homeStorage.close()
    this.listeners.clear()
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
    if (this.storage === undefined) return
    try {
      const raw = full ?? this.storage.getItem(USAGE_CACHE_STORAGE_KEY)
      if (raw === null || raw === '') return
      const parsed: unknown = JSON.parse(raw)
      if (!isPlainObject(parsed)) return
      for (const [id, rec] of Object.entries(parsed)) {
        if (!isPlainObject(rec) || !isPlainObject(rec.days)) continue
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
          cleanDays[dk] = {
            calls: sanitizeNum(rawDay.calls),
            input: sanitizeNum(rawDay.input),
            output: sanitizeNum(rawDay.output),
            cacheRead: sanitizeNum(rawDay.cacheRead),
            cacheWrite: sanitizeNum(rawDay.cacheWrite),
            missingCacheInput: cachedMissingCacheInput(rawDay),
            total: sanitizeNum(rawDay.total),
            hours,
            models,
          }
        }
        const sessionId = typeof rec.sessionId === 'string' && rec.sessionId !== '' ? rec.sessionId : id
        const tail = rec.lastUsage
        const validTail = isPlainObject(tail) && typeof tail.model === 'string'
          && typeof tail.time === 'number' && Number.isFinite(tail.time) && tail.time > 0
          && [tail.turn, tail.step].every(value => value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0))
          && [tail.input, tail.output, tail.cacheRead, tail.cacheWrite, tail.missingCacheInput].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)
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
            || typeof rec.usageObservation.tokens === 'number' && Number.isFinite(rec.usageObservation.tokens) && rec.usageObservation.tokens >= 0)
            ? { usageObservation: { tokens: rec.usageObservation.tokens as number | null,
              complete: rec.usageObservation.tokens !== null && rec.usageObservation.complete === true } } : {},
          ...complete && typeof rec.historySeq === 'number' && Number.isSafeInteger(rec.historySeq) && rec.historySeq >= -1
            ? { historySeq: rec.historySeq, historyVersion: 3 as const,
              ...typeof rec.historyModel === 'string' ? { historyModel: rec.historyModel } : {},
              ...validTail ? { lastUsage: tail as unknown as UsageStepSample } : {} } : {},
          days: cleanDays,
        })
      }
    } catch {
      // Ignore corrupt cache entries.
    }
  }

  private saveToCache(): void {
    if (this.storage === undefined) return
    try {
      this.homeStorage.save(this.records)
    } catch {
      // Ignore storage quota restrictions.
    }
  }

  private emit(): void {
    this.cachedSnapshot = this.buildSnapshot()
    for (const listener of this.listeners) {
      listener()
    }
  }
}
