/**
 * Numeric task coverage adapted from beta.10 Pulse task-usage/delegated-usage.
 * Copyright (c) 2026 AG Pulse contributors — MIT; derivative GPL-3.0-only.
 * Harness owns request settlement and lineage. Its whole tokenUsage projection
 * is consumed once per Session; no foreign trajectory reader, request-ID guess,
 * text, labels, timing or context windows are combined or retained here.
 */
import {
  buildSummaryFallbackRollup, isPlainObject, normalizeWorkspaceCwd,
  type SessionDailyModelRollup, type UsageSessionSummary,
} from './usage-core.ts'

type Values = NonNullable<NonNullable<UsageSessionSummary['projections']>['values']> & {
  subagentCatalog?: readonly { id: string; mode: string }[] | undefined
}

/** Structural view of the public Harness list; byId also holds catalog-only children. */
export interface NativeUsageList {
  byId: Readonly<Record<string, {
    updatedAt: number
    cwd?: string | undefined
    parentId?: string | undefined
    /**
     * Harness rc.3 distinguishes subagents, side chats and rewind-created
     * sessions. A rewind is an ordinary main session for usage accounting;
     * only an explicit subagent participates in the delegated subtree.
     */
    origin?: 'subagent' | 'side' | 'rewind' | undefined
    projectionValues?: Values | undefined
  }>>
  projectionsBySession?: Readonly<Record<string, { values: Values }>> | undefined
}

/** Checked lower-bound totals and loaded-source coverage, never provider quota. */
export interface SubagentTokenSplit {
  readonly subagents: number
  readonly loadedSubagents: number
  readonly ownTokens: number | null
  readonly delegatedTokens: number | null
  readonly ownComplete: boolean
  readonly delegatedComplete: boolean
  readonly state: 'ready' | 'partial' | 'loading'
}

const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const add = (left: number | null, right: number | null): number | null =>
  left !== null && right !== null && count(left + right) ? left + right : null

/** Map a single native snapshot without dropping zero-use or unopened known children. */
export function buildNativeUsageRecords(list: NativeUsageList): SessionDailyModelRollup[] {
  const records = new Map<string, SessionDailyModelRollup>()
  const catalogs: Array<readonly [string, NonNullable<Values['subagentCatalog']>]> = []
  for (const [sessionId, row] of Object.entries(list.byId)) {
    const live = list.projectionsBySession?.[sessionId]?.values
    // A whole projection replaces its previous value; an absent key does not.
    const usage = live?.tokenUsage ?? row.projectionValues?.tokenUsage
    const stats = live?.sessionStats ?? row.projectionValues?.sessionStats
    const catalog = live?.subagentCatalog ?? row.projectionValues?.subagentCatalog
    if (catalog) catalogs.push([sessionId, catalog])
    const fields = [usage?.uncachedInputTokens, usage?.outputTokens, usage?.cacheReadTokens, usage?.cacheWriteTokens]
    const known = fields.filter(count)
    const tokens = known.length > 0 ? known.reduce<number | null>(add, 0) : null
    const complete = tokens !== null && known.length === fields.length && usage?.cacheReadIncomplete !== true
    const summary: UsageSessionSummary = { sessionId, updatedAt: row.updatedAt, cwd: row.cwd,
      parentSessionId: row.parentId, origin: row.origin,
      projections: { values: { sessionStats: stats, tokenUsage: usage === undefined ? undefined : {
        uncachedInputTokens: count(usage.uncachedInputTokens) ? usage.uncachedInputTokens : 0,
        outputTokens: count(usage.outputTokens) ? usage.outputTokens : 0,
        cacheReadTokens: count(usage.cacheReadTokens) ? usage.cacheReadTokens : undefined,
        cacheWriteTokens: count(usage.cacheWriteTokens) ? usage.cacheWriteTokens : 0,
        ...usage.cacheReadIncomplete === true ? { cacheReadIncomplete: true } : {},
      } } } }
    // An unsafe sum is unavailable, not a rounded or overflowing dashboard total.
    const baseline = tokens === null ? null : buildSummaryFallbackRollup(summary)
    records.set(sessionId, { ...baseline ?? {
      sessionId, updatedAt: row.updatedAt, cwd: normalizeWorkspaceCwd(row.cwd),
      subagent: row.origin === 'subagent', parentSessionId: row.parentId ?? '',
      calls: 0, hasModelDetail: false, days: {},
    }, usageObservation: { tokens, complete } })
  }
  for (const [parentId, catalog] of catalogs) {
    for (const child of Array.isArray(catalog) ? catalog : []) {
      if (!isPlainObject(child) || typeof child.id !== 'string') continue
      const childId = child.id
      if (childId === '' || childId === parentId || records.has(childId)) continue
      // External and unopened catalog members have identity but no local usage.
      records.set(childId, { sessionId: childId, parentSessionId: parentId, subagent: true,
        updatedAt: 0, cwd: '', calls: 0, hasModelDetail: false, days: {},
        usageObservation: { tokens: null, complete: false } })
    }
  }
  return [...records.values()]
}

/** Derive one coherent observation per Session; history-only rollups infer coverage from their day buckets. */
function rollupObservation(record: SessionDailyModelRollup | undefined): { tokens: number | null; complete: boolean } {
  if (record === undefined) return { tokens: null, complete: false }
  if (record.usageObservation !== undefined) {
    const tokens = record.usageObservation.tokens === null
      ? null : count(record.usageObservation.tokens) ? record.usageObservation.tokens : null
    return { tokens, complete: record.usageObservation.complete === true && tokens !== null }
  }
  let tokens: number | null = 0
  let hasDay = false
  let complete = true
  for (const day of Object.values(isPlainObject(record.days) ? record.days : {})) {
    if (!isPlainObject(day)) { complete = false; continue }
    hasDay = true
    const dayTotal = count(day.total) ? day.total : null
    if (dayTotal === null || (typeof day.partial === 'number' && day.partial > 0)) complete = false
    tokens = add(tokens, dayTotal)
  }
  // Empty history-only rollups cannot distinguish measured zero from missing coverage.
  return { tokens: hasDay ? tokens : null, complete: hasDay && complete && tokens !== null }
}

/** Sum each actual descendant once, with cycle protection and checked integer arithmetic. */
export function deriveUsageSubagentSplit(
  records: readonly SessionDailyModelRollup[], sessionId: string, loading = false,
): SubagentTokenSplit {
  // A repeated observation replaces one coherent row only when it is more
  // complete or reports at least as many known tokens, mirroring upstream
  // whole-row selection and never adding snapshots of the same Session.
  const byId = new Map<string, SessionDailyModelRollup>()
  for (const record of records) {
    const previous = byId.get(record.sessionId)
    if (previous === undefined) {
      byId.set(record.sessionId, record)
      continue
    }
    const a = rollupObservation(previous), b = rollupObservation(record)
    const preferNext = a.complete !== b.complete ? b.complete
      : a.tokens === null ? b.tokens !== null
        : b.tokens === null ? false : b.tokens >= a.tokens
    if (preferNext) byId.set(record.sessionId, record)
  }
  const own = rollupObservation(sessionId ? byId.get(sessionId) : undefined)
  const children = new Map<string, SessionDailyModelRollup[]>()
  for (const record of byId.values()) {
    if (!record.subagent || !record.parentSessionId) continue
    const list = children.get(record.parentSessionId) ?? []
    list.push(record); children.set(record.parentSessionId, list)
  }
  const seen = new Set([sessionId])
  const pending = sessionId ? [...children.get(sessionId) ?? []] : []
  let subagents = 0, loadedSubagents = 0, delegatedTokens: number | null = 0, delegatedComplete = true
  for (let index = 0; index < pending.length; index++) {
    const child = pending[index]!
    if (seen.has(child.sessionId)) continue
    seen.add(child.sessionId); subagents++
    const value = rollupObservation(child)
    if (value.tokens !== null) {
      loadedSubagents++
      delegatedTokens = add(delegatedTokens, value.tokens)
    }
    delegatedComplete &&= value.complete
    pending.push(...children.get(child.sessionId) ?? [])
  }
  // Unknown children still count; a missing total must not look like measured 0.
  if (subagents > 0 && loadedSubagents === 0) delegatedTokens = null
  delegatedComplete &&= delegatedTokens !== null
  return { subagents, loadedSubagents, ownTokens: own.tokens, delegatedTokens,
    ownComplete: own.complete, delegatedComplete,
    state: loading ? 'loading' : own.complete && delegatedComplete ? 'ready' : 'partial' }
}
