/**
 * Live DSH client usage collector: seeds immediate baseline totals from
 * `connection.api.sessions.list` (`projections.values.{tokenUsage, sessionStats}`),
 * performs bounded incremental `sessions.history` backfill (newest 30 sessions,
 * 90-day cutoff, concurrency 3, `AbortController`), tracks active workspace `cwd`
 * via `ctx.workspaces`, and persists per-session rollups in `localStorage`.
 *
 * Quota telemetry uses an explicit optional `QuotaSnapshotProvider | null`
 * (`null` by default -> honest empty state, zero fabricated quota numbers).
 */

import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
import type { ISessions, IWorkspaces, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { SubagentTokenSplit } from './telemetry-core.ts'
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
} from './usage-core.ts'

function sanitizeNum(v: unknown): number {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : 0
  return Number.isFinite(n) && n > 0 ? n : 0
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

/** Reactive collector state emitted to {@link HomeStudioPanel}. */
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
  private refreshPromise: Promise<void> | null = null
  private cachedSnapshot: UsageCollectorSnapshot

  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined

  /**
   * @param deps - Service getters and optional storage/quota provider overrides.
   */
  constructor(private readonly deps: UsageCollectorDeps) {
    this.quotaProvider = deps.quotaProvider ?? null
    if (deps.storage !== undefined) {
      this.storage = deps.storage
    } else {
      /* v8 ignore next -- SSR localStorage guard */
      this.storage = typeof localStorage === 'undefined' ? undefined : localStorage
    }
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
   * Read current stable immutable snapshot for React `useSyncExternalStore`.
   * @returns Current immutable collector snapshot.
   */
  getSnapshot(): UsageCollectorSnapshot {
    return this.cachedSnapshot
  }

  /**
   * Compute subagent count and own vs delegated token totals for an active parent session.
   * @param sessionId - Active parent session identifier.
   * @returns Subagent count and own/delegated token split.
   */
  getSubagentSplit(sessionId: string): SubagentTokenSplit {
    if (sessionId === '') {
      return { subagents: 0, ownTokens: 0, delegatedTokens: 0 }
    }
    const sumRecordTokens = (rec: SessionDailyModelRollup): number => {
      let sum = 0
      for (const day of Object.values(rec.days)) {
        sum += day.total
      }
      return sum
    }
    const ownRec = this.records.get(sessionId)
    const ownTokens = ownRec !== undefined ? sumRecordTokens(ownRec) : 0
    let subagents = 0
    let delegatedTokens = 0
    for (const rec of this.records.values()) {
      if (rec.subagent && rec.parentSessionId === sessionId) {
        subagents += 1
        delegatedTokens += sumRecordTokens(rec)
      }
    }
    return { subagents, ownTokens, delegatedTokens }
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
    if (this.destroyed) return
    const sessions = this.deps.getSessions()
    if (sessions !== undefined && typeof sessions.list.subscribe === 'function') {
      this.unsubSessions = sessions.list.subscribe(() => {
        this.syncActiveWorkspace()
        void this.refresh()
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
   * Register or clear an optional live quota snapshot provider.
   * @param provider - Quota snapshot provider, or `null` to clear.
   */
  setQuotaProvider(provider: QuotaSnapshotProvider | null): void {
    this.quotaProvider = provider
    if (provider === null) {
      this.quotaAbort?.abort()
      this.quotaAbort = null
      this.quotaLoading = false
      this.quotaSnapshot = null
      this.emit()
    }
  }

  /** Refresh live quota snapshot via optional provider (if configured). */
  async refreshQuotas(): Promise<void> {
    this.quotaAbort?.abort()
    this.quotaAbort = null
    if (this.destroyed || this.quotaProvider === null) {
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
   * Refresh usage records from `connection.api.sessions.list` and incremental
   * `connection.api.sessions.history`.
   * @param force - When `true`, aborts any in-flight refresh and starts a fresh pass.
   */
  async refresh(force = false): Promise<void> {
    if (this.destroyed) return
    if (this.refreshPromise !== null && !force) {
      return this.refreshPromise
    }

    const run = async (): Promise<void> => {
      const conn = this.deps.getConnection()
      if (conn === undefined || typeof conn.api.sessions.list !== 'function') {
        return
      }

      this.inflightAbort?.abort()
      const abort = new AbortController()
      const isStopped = (): boolean => this.destroyed || abort.signal.aborted
      this.inflightAbort = abort
      this.loading = true
      this.emit()

      try {
        const listRes = await conn.api.sessions.list({}, abort.signal)
        /* v8 ignore next -- aborted/destroyed guard */
        if (isStopped()) return
        const rawResp = listRes as { result?: { ok?: boolean; value?: { items?: UsageSessionSummary[] } } } | undefined
        const items = rawResp?.result?.ok === true && Array.isArray(rawResp.result.value?.items)
          ? rawResp.result.value.items
          : []

        const nowMs = Date.now()
        const cutoffMs = nowMs - BACKFILL_CUTOFF_MS
        const needBackfill: UsageSessionSummary[] = []

        for (const item of items) {
          if (item.blank) continue
          const cached = this.records.get(item.sessionId)
          const seed = buildSummaryFallbackRollup(item)
          if (cached === undefined && seed !== null) {
            this.records.set(item.sessionId, seed)
          }
          const stale = cached === undefined || !cached.hasModelDetail || item.updatedAt > cached.updatedAt
          if (stale && item.updatedAt >= cutoffMs) {
            needBackfill.push(item)
          }
        }

        needBackfill.sort((a, b) => b.updatedAt - a.updatedAt)
        const queue = needBackfill.slice(0, MAX_BACKFILL_SESSIONS)
        this.emit()

        let cursor = 0
        const worker = async (): Promise<void> => {
          while (cursor < queue.length && !isStopped()) {
            const summary = queue[cursor]
            cursor += 1
            /* v8 ignore next -- loop bounds guarantee summary exists */
            if (summary === undefined) continue
            try {
              const histRes = await conn.api.sessions.history(
                { sessionId: summary.sessionId as SessionId, maxMessages: 200 },
                abort.signal,
              )
              /* v8 ignore next -- aborted/destroyed guard */
              if (isStopped()) return
              const parsed = histRes as { result?: { ok?: boolean; value?: { events?: UsageHistoryEntry[] } } } | undefined
              const events = parsed?.result?.ok === true && Array.isArray(parsed.result.value?.events)
                ? parsed.result.value.events
                : []
              const rollup = extractUsageFromEvents(
                summary.sessionId,
                summary.cwd,
                summary.updatedAt,
                events,
                summary.origin === 'subagent' || Boolean(summary.parentSessionId),
                summary.parentSessionId ?? '',
              )
              if (rollup.calls > 0) {
                this.records.set(summary.sessionId, rollup)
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
      }
    })
    this.refreshPromise = promise
    return promise
  }

  /** Abort in-flight requests and detach subscriptions. */
  destroy(): void {
    this.destroyed = true
    this.inflightAbort?.abort()
    this.inflightAbort = null
    this.quotaAbort?.abort()
    this.quotaAbort = null
    this.unsubSessions?.()
    this.unsubSessions = null
    this.unsubWorkspaces?.()
    this.unsubWorkspaces = null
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

  private loadFromCache(): void {
    if (this.storage === undefined) return
    try {
      const raw = this.storage.getItem(USAGE_CACHE_STORAGE_KEY)
      if (raw === null || raw === '') return
      const parsed: unknown = JSON.parse(raw)
      if (!isPlainObject(parsed)) return
      for (const [id, rec] of Object.entries(parsed)) {
        if (!isPlainObject(rec) || !isPlainObject(rec.days)) continue
        const cleanDays: Record<string, UsageDayBucket> = {}
        for (const [dk, rawDay] of Object.entries(rec.days)) {
          if (!isPlainObject(rawDay)) continue
          const rawHours = Array.isArray(rawDay.hours) ? rawDay.hours : null
          const hours = rawHours !== null
            ? Array.from({ length: 24 }, (_, h) => sanitizeNum(rawHours[h]))
            : new Array<number>(24).fill(0)
          const models: Record<string, UsageModelBucket> = {}
          if (isPlainObject(rawDay.models)) {
            for (const [mk, rawModel] of Object.entries(rawDay.models)) {
              if (!isPlainObject(rawModel)) continue
              models[mk] = {
                input: sanitizeNum(rawModel.input),
                output: sanitizeNum(rawModel.output),
                cacheRead: sanitizeNum(rawModel.cacheRead),
                cacheWrite: sanitizeNum(rawModel.cacheWrite),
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
            total: sanitizeNum(rawDay.total),
            hours,
            models,
          }
        }
        const sessionId = typeof rec.sessionId === 'string' && rec.sessionId !== '' ? rec.sessionId : id
        this.records.set(sessionId, {
          sessionId,
          updatedAt: sanitizeNum(rec.updatedAt),
          cwd: typeof rec.cwd === 'string' ? rec.cwd : '',
          subagent: rec.subagent === true,
          parentSessionId: typeof rec.parentSessionId === 'string' ? rec.parentSessionId : '',
          calls: sanitizeNum(rec.calls),
          hasModelDetail: rec.hasModelDetail === true,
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
      const entries = [...this.records.entries()]
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, 600)
      this.storage.setItem(USAGE_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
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
