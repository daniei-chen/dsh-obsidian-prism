/**
 * Pure client-side usage rollup, contribution heatmap, chart scaling, and quota
 * forecast math ported from Obsidian Prism `usage-core.js` for DeepSeek Harness.
 * Zero DOM or Node dependencies; 100% deterministic for unit testing.
 * Copyright (C) 2026 RMvdesi / Obsidian Prism — GPL-3.0-only.
 * Modified 2026-12-12: native unknown coverage, cache, lineage and window review;
 * preserve partial summary observations and provider-owned quota remaining.
 */

/** Number of weeks rendered horizontally in the Home Studio heatmap. */
export const HOME_HEAT_WEEKS = 26
/** Number of intensity levels in the contribution heatmap. */
export const HOME_HEAT_STEPS = 5
/** Default number of days displayed in the stacked model bar chart. */
export const HOME_CHART_DAYS = 30
/** Maximum number of model legend rows shown below the chart. */
export const HOME_MODEL_ROWS = 6
/** Number of discrete `--_d0..--_d9` model chart color slots. */
export const HOME_MODEL_COLOUR_COUNT = 10

/** Range selector IDs supported by the Overview tab. */
export const HOME_OVERVIEW_RANGES = ['7d', '30d', '90d', 'all'] as const
/** Range selector IDs supported by the Models tab. */
export const HOME_MODEL_RANGES = ['14d', '30d', '60d', '90d'] as const
/** Union of supported Home Studio date range identifiers. */
export type HomeRangeId = '7d' | '14d' | '30d' | '60d' | '90d' | 'all'

/** Mapping from {@link HomeRangeId} to trailing day count (`0` means unbounded). */
export const RANGE_DAYS_MAP: Readonly<Record<HomeRangeId, number>> = {
  '7d': 7,
  '14d': 14,
  '30d': 30,
  '60d': 60,
  '90d': 90,
  all: 0,
}

/** Per-model token and call bucket for a single day. */
export interface UsageModelBucket {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  missingCacheInput: number
  total: number
  calls: number
}

/** Aggregated activity for one calendar day (`YYYY-MM-DD`). */
export interface UsageDayBucket {
  calls: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  missingCacheInput: number
  /** Requests observed with at least one unknown or invalid component. */
  partial?: number | undefined
  total: number
  hours: number[]
  models: Record<string, UsageModelBucket>
}

/** Latest provider usage sample; repeated turn/step coordinates replace its contribution. */
export interface UsageStepSample {
  turn: number | null
  step: number | null
  time: number
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  missingCacheInput: number
  /** `1` when any usage component was absent or malformed; `0` when all were known. */
  partial?: number | undefined
}

/** Cached per-session usage rollup record. */
export interface SessionDailyModelRollup {
  sessionId: string
  updatedAt: number
  cwd: string
  subagent: boolean
  parentSessionId: string
  calls: number
  hasModelDetail: boolean
  /** Last event sequence included by a complete history read; absent on summary-only or legacy cache records. */
  historySeq?: number | undefined
  /** Usage-fold version for cache invalidation when settlement semantics change. */
  historyVersion?: 3 | undefined
  /** Latest sample retained for replacement by a later chunk or final message. */
  lastUsage?: UsageStepSample | undefined
  /** Model from the latest logged request route, reused by subsequent usage chunks. */
  historyModel?: string | undefined
  /** Numeric native projection coverage; absent on historical/legacy rollups. */
  usageObservation?: { tokens: number | null; complete: boolean } | undefined
  days: Record<string, UsageDayBucket>
}

/** Minimal structural view of a DSH session summary for rollup generation. */
export interface UsageSessionSummary {
  sessionId: string
  updatedAt: number
  blank?: boolean | undefined
  parentSessionId?: string | undefined
  /** Harness rc.3 may identify side chats and rewind-created sessions too. */
  origin?: 'subagent' | 'side' | 'rewind' | undefined
  cwd?: string | undefined
  projections?: {
    asOfSeq?: number | undefined
    values?: {
      tokenUsage?: {
        uncachedInputTokens?: number | undefined
        outputTokens?: number | undefined
        cacheReadTokens?: number | undefined
        cacheWriteTokens?: number | undefined
        cacheReadIncomplete?: true | undefined
      } | undefined
      sessionStats?: {
        turns?: number | undefined
        steps?: number | undefined
      } | undefined
    } | undefined
  } | undefined
}

/** Minimal structural view of a DSH `sessions.history` entry. */
export interface UsageHistoryEntry {
  event: {
    type: string
    seq: number
    time: number
    data?: Record<string, unknown> | undefined
  }
}

/** Single heatmap cell in the 7x26 contribution grid. */
export interface HeatmapCell {
  date: string
  tokens: number
  level: number
}

/** Heatmap output containing ordered cells and maximum daily tokens. */
export interface HeatmapGridResult {
  cells: HeatmapCell[]
  peak: number
}

/** Model summary row for the Home Studio `Models` view. */
export interface AggregatedModelRow {
  id: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  tokens: number
  subagentTokens: number
  cacheHitRate: number | null
  calls: number
  sessions: number
}

/** Daily chart column with per-model token breakdown. */
export interface DailyModelPoint {
  date: string
  total: number
  models: Record<string, number>
}

/** Complete Home Studio usage aggregation snapshot. */
export interface AggregatedUsageResult {
  sessions: number
  subagentSessions: number
  calls: number
  tokens: number
  mainTokens: number
  subagentTokens: number
  /** Known tokens from Sessions without a usable date bucket; included in `tokens`, excluded from dated charts. */
  unknownTokens: number
  /** Sessions with displayed usage that includes at least one incomplete observation. */
  partialSessions: number
  totalInput: number
  cacheReadTokens: number
  cacheHitRate: number | null
  activeDays: number
  peakHour: number | null
  topModel: string | null
  grid: HeatmapGridResult
  models: AggregatedModelRow[]
  modelDays: DailyModelPoint[]
  isEmpty: boolean
}

/** Quota window bucket from an optional live quota provider. */
export interface UsageQuotaBucket {
  id?: string | undefined
  remaining?: number | string | undefined
  remainingFraction?: number | string | undefined
  resetAt?: number | string | undefined
  resetTime?: number | string | undefined
  available?: boolean | undefined
  disabled?: boolean | undefined
  expired?: boolean | undefined
}

/** Quota group containing 5-hour and/or weekly rolling windows. */
export interface UsageQuotaGroup {
  id: string
  name: string
  windows?: {
    '5h'?: UsageQuotaBucket | undefined
    weekly?: UsageQuotaBucket | undefined
  } | undefined
  fiveHour?: UsageQuotaBucket | undefined
  weekly?: UsageQuotaBucket | undefined
}

/** Live quota snapshot payload (optional; `null` when host does not expose quotas). */
export interface UsageQuotaSnapshot {
  updatedAt: number
  groups: UsageQuotaGroup[]
}

/** Linear burn forecast for one quota window. */
export interface QuotaWindowForecast {
  window: '5h' | 'weekly'
  remaining: number
  endRemaining: number
  forecastDrop: number
  willExhaust: boolean
  exhaustInMs: number | null
  paceRatio: number
  status: 'ok' | 'tight' | 'exhaust' | 'idle'
  resetAtMs: number | null
  resetInMs: number
}

/** Pace summary for a quota group. */
export interface QuotaGroupPace {
  status: 'ok' | 'tight' | 'exhaust' | 'idle'
  primary: QuotaWindowForecast | null
  forecasts: QuotaWindowForecast[]
}

/**
 * Type guard checking whether a value is a non-null, non-array plain object.
 * @param v - Arbitrary unknown value.
 * @returns `true` when `v` is a plain object record.
 */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function numAt(arr: readonly number[], index: number): number {
  /* v8 ignore next -- fixed-length/bounded array index */
  return arr[index] ?? 0
}

function toNum(v: unknown): number {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : 0
  return Number.isFinite(n) ? n : 0
}

function toNonNegNum(v: unknown): number {
  return Math.max(0, toNum(v))
}

/** Strict token count matching the native projection contract; malformed values stay unknown. */
function tokenCountValue(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : null
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value)
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
  }
  return null
}

/** Checked safe-integer sum; any unknown component or overflow stays unavailable. */
function checkedCountSum(values: readonly (number | null)[]): number | null {
  let total = 0
  for (const value of values) {
    if (value === null) return null
    total += value
    if (!Number.isSafeInteger(total) || total < 0) return null
  }
  return total
}

function usageMap<T>(): Record<string, T> {
  // Native model identifiers are opaque, including Object.prototype property names.
  return Object.create(null) as Record<string, T>
}

function unknownCacheInput(bucket: {
  input?: unknown; cacheRead?: unknown; cacheWrite?: unknown; missingCacheInput?: unknown
}): number {
  const missing = bucket.missingCacheInput
  return typeof missing === 'number' && Number.isFinite(missing) && missing >= 0
    ? missing : toNonNegNum(bucket.input) + toNonNegNum(bucket.cacheRead) + toNonNegNum(bucket.cacheWrite)
}

function pad2(v: number): string {
  return v < 10 ? `0${v}` : String(v)
}

/**
 * Normalize a filesystem workspace `cwd` path across Windows/POSIX separators.
 * @param cwd - Raw workspace path.
 * @returns Normalized comparison path, or `''` when absent.
 */
export function normalizeWorkspaceCwd(cwd?: string | null): string {
  if (typeof cwd !== 'string') return ''
  const normalized = cwd.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (normalized === '') return ''
  return /^[a-zA-Z]:/.test(normalized) ? normalized.toLowerCase() : normalized
}

/**
 * Format a `Date` or epoch ms into local `YYYY-MM-DD`.
 * @param input - Date instance or Unix epoch milliseconds.
 * @returns Calendar date key.
 */
export function homeDayKey(input: Date | number): string {
  const d = input instanceof Date ? input : new Date(input)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/**
 * Compute inclusive start calendar key (`YYYY-MM-DD`) for `windowDays` trailing days.
 * @param windowDays - Number of days (`0` returns `null` for unbounded range).
 * @param nowDate - Reference current date.
 * @returns Start `YYYY-MM-DD` string or `null`.
 */
export function homeRangeStart(windowDays: number, nowDate?: Date): string | null {
  if (windowDays <= 0) return null
  const start = nowDate !== undefined ? new Date(nowDate.getTime()) : new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - (windowDays - 1))
  return homeDayKey(start)
}

/**
 * Format an integer with comma thousands separators.
 * @param count - Raw numeric count.
 * @returns Comma-separated integer string.
 */
export function formatHomeCount(count: number): string {
  const value = Math.round(toNum(count))
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * Format token counts compactly (`1.2k`, `3.4M`, `1.1B`).
 * @param count - Non-negative token count.
 * @returns Compact human-readable token label.
 */
export function formatCompactTokens(count: number): string {
  const value = Math.max(0, toNum(count))
  const units: ReadonlyArray<readonly [number, string]> = [
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ]
  for (const [divisor, suffix] of units) {
    const scaled = Math.round((value / divisor) * 10) / 10
    if (scaled >= 1) return `${scaled}${suffix}`
  }
  return String(Math.round(value))
}

function emptyDayBucket(): UsageDayBucket {
  return {
    calls: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    missingCacheInput: 0,
    total: 0,
    hours: new Array<number>(24).fill(0),
    models: usageMap(),
  }
}

function emptyModelBucket(): UsageModelBucket {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, missingCacheInput: 0, total: 0, calls: 0 }
}

/**
 * Extract per-day and per-model usage buckets from DSH `sessions.history` events.
 * Usage chunks survive failed requests; later samples replace the same turn/step,
 * matching native token-meter settlement. Logged request routes identify chunk-only usage.
 * @param sessionId - Target session identifier.
 * @param cwd - Session workspace directory path.
 * @param updatedAt - Session last-updated timestamp in ms.
 * @param events - Chronological session history entries.
 * @param subagent - Whether this session belongs to a subagent.
 * @param parentSessionId - Parent session identifier when `subagent` is `true`.
 * @param base - Complete earlier rollup, including its latest replaceable usage sample.
 * @returns Aggregated per-session daily/model rollup.
 */
export function extractUsageFromEvents(
  sessionId: string,
  cwd: string | undefined,
  updatedAt: number,
  events: readonly UsageHistoryEntry[],
  subagent = false,
  parentSessionId = '',
  base?: SessionDailyModelRollup,
): SessionDailyModelRollup {
  const rollup = mergeUsageRecordDelta(base, {
    sessionId, updatedAt, cwd: normalizeWorkspaceCwd(cwd), subagent, parentSessionId,
    calls: 0, hasModelDetail: false, days: {},
  })
  let lastUsage = base?.lastUsage
  let historyModel = base?.historyModel

  const contribute = (sample: UsageStepSample, direction: 1 | -1): void => {
    const total = sample.input + sample.output + sample.cacheRead + sample.cacheWrite
    if (!Number.isSafeInteger(total) || total <= 0) return
    const date = new Date(sample.time)
    const key = homeDayKey(date)
    const day = rollup.days[key] ?? (rollup.days[key] = emptyDayBucket())
    const model = day.models[sample.model] ?? (day.models[sample.model] = emptyModelBucket())
    for (const bucket of [day, model]) {
      bucket.calls += direction
      bucket.input += direction * sample.input
      bucket.output += direction * sample.output
      bucket.cacheRead += direction * sample.cacheRead
      bucket.cacheWrite += direction * sample.cacheWrite
      bucket.missingCacheInput += direction * sample.missingCacheInput
      bucket.total += direction * total
    }
    const partialDelta = direction * (sample.partial ?? 0)
    if (partialDelta !== 0) {
      const nextPartial = (day.partial ?? 0) + partialDelta
      if (nextPartial > 0) day.partial = nextPartial
      else delete day.partial
    }
    const hour = date.getHours()
    day.hours[hour] = numAt(day.hours, hour) + direction
    rollup.calls += direction
    if (model.calls === 0) delete day.models[sample.model]
    if (day.calls === 0) delete rollup.days[key]
  }

  for (const entry of events) {
    const ev = entry.event
    if (ev.data === undefined) continue
    if (ev.type === 'request/context' || ev.type === 'request/header') {
      const header = ev.data.header
      const config = isPlainObject(header) ? header.config : undefined
      const model = ev.type === 'request/context' ? ev.data.model
        : isPlainObject(config) ? config.model : undefined
      if (typeof model === 'string' && model.trim() !== '') historyModel = model.trim()
      continue
    }
    const chunk = ev.data.chunk
    const usage = ev.type === 'assistant/message' ? ev.data.usage
      : ev.type === 'assistant/chunk' && isPlainObject(chunk) && chunk.type === 'usage'
        ? chunk.usage : undefined
    if (!isPlainObject(usage)) continue
    const ts = toNum(ev.time) || updatedAt
    if (ts <= 0) continue
    const msg = ev.data.message as { source?: { model?: unknown; provider?: unknown } } | undefined
    const rawInput = usage.inputTokens
    const rawCacheRead = usage.cacheReadTokens
    const rawCacheWrite = usage.cacheWriteTokens
    const cacheReadCount = rawCacheRead === undefined ? null : tokenCountValue(rawCacheRead)
    const cacheWriteCount = rawCacheWrite === undefined ? 0 : tokenCountValue(rawCacheWrite)
    const inputCount = rawInput !== undefined
      ? tokenCountValue(rawInput)
      : rawCacheRead !== undefined || rawCacheWrite !== undefined
        ? cacheReadCount !== null && cacheWriteCount !== null ? 0 : null
        : null
    const outputCount = tokenCountValue(usage.outputTokens)
    const input = inputCount ?? 0
    const cacheWrite = cacheWriteCount ?? 0
    const cacheRead = cacheReadCount ?? 0
    const missingCacheSum = checkedCountSum([input, cacheRead, cacheWrite])
    const missingCacheInput = inputCount === null || cacheReadCount === null || cacheWriteCount === null
      ? missingCacheSum ?? 0 : 0
    const partial = inputCount === null || cacheReadCount === null || cacheWriteCount === null || outputCount === null ? 1 : 0
    const sample: UsageStepSample = {
      turn: typeof ev.data.turn === 'number' ? ev.data.turn : null,
      step: typeof ev.data.step === 'number' ? ev.data.step : null,
      time: ts,
      model: typeof msg?.source?.model === 'string' && msg.source.model.trim() !== ''
        ? msg.source.model.trim() : historyModel ?? 'unknown',
      input,
      output: outputCount ?? 0,
      cacheRead,
      cacheWrite,
      missingCacheInput,
      partial,
    }
    if (lastUsage !== undefined && sample.turn !== null && sample.step !== null
      && lastUsage.turn === sample.turn && lastUsage.step === sample.step) contribute(lastUsage, -1)
    contribute(sample, 1)
    lastUsage = sample
  }

  return {
    ...rollup,
    hasModelDetail: Object.values(rollup.days).some(day => Object.keys(day.models).some(model => model !== 'unknown')),
    ...lastUsage === undefined ? {} : { lastUsage },
    ...historyModel === undefined ? {} : { historyModel },
  }
}

/**
 * Seed a lightweight baseline rollup directly from `SessionSummary.projections.values`
 * before or without detailed `sessions.history` backfill.
 * Returns `null` when no token usage is recorded on the summary.
 * @param summary - DSH session summary projection.
 * @returns Seeded session rollup or `null` when usage is absent.
 */
export function buildSummaryFallbackRollup(summary: UsageSessionSummary): SessionDailyModelRollup | null {
  const tu = summary.projections?.values?.tokenUsage
  if (tu === undefined) return null
  // Native Session wire counts are JSON numbers; strings, fractions and unsafe integers stay unknown.
  const count = (value: unknown): number | null =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
  const inputCount = count(tu.uncachedInputTokens)
  const cacheReadCount = count(tu.cacheReadTokens)
  const cacheWriteCount = count(tu.cacheWriteTokens)
  const outputCount = count(tu.outputTokens)
  const input = inputCount ?? 0
  const cacheRead = cacheReadCount ?? 0
  const cacheWrite = cacheWriteCount ?? 0
  const output = outputCount ?? 0
  const total = checkedCountSum([input, cacheRead, cacheWrite, output])
  if (total === null || total <= 0) return null
  const complete = inputCount !== null && cacheReadCount !== null && cacheWriteCount !== null && outputCount !== null
    && tu.cacheReadIncomplete !== true

  const ts = toNum(summary.updatedAt)
  if (ts <= 0) return null

  const turns = Math.max(1, toNum(summary.projections?.values?.sessionStats?.turns))
  const d = new Date(ts)
  const dk = homeDayKey(d)
  const day = emptyDayBucket()
  day.calls = turns
  day.input = input
  day.output = output
  day.cacheRead = cacheRead
  day.cacheWrite = cacheWrite
  day.missingCacheInput = tu.cacheReadIncomplete === true || inputCount === null || cacheReadCount === null || cacheWriteCount === null
    ? input + cacheRead + cacheWrite : 0
  day.total = total
  day.hours[d.getHours()] = turns
  // A summary reports real usage without a model route; keep it visible without guessing one.
  const { hours: _hours, models: _models, ...unknown } = day
  day.models.unknown = unknown

  return {
    sessionId: summary.sessionId,
    updatedAt: summary.updatedAt,
    cwd: normalizeWorkspaceCwd(summary.cwd),
    subagent: summary.origin === 'subagent',
    parentSessionId: summary.parentSessionId ?? '',
    calls: turns,
    hasModelDetail: false,
    usageObservation: { tokens: total, complete },
    days: { [dk]: day },
  }
}

/**
 * Merge a delta session rollup onto a base rollup (preserving immutable input objects).
 * @param baseRec - Existing session rollup or `undefined`.
 * @param deltaRec - Incremental rollup delta to merge.
 * @returns Merged session rollup.
 */
export function mergeUsageRecordDelta(
  baseRec: SessionDailyModelRollup | undefined,
  deltaRec: SessionDailyModelRollup,
): SessionDailyModelRollup {
  if (baseRec === undefined) return deltaRec
  const days = usageMap<UsageDayBucket>()

  if (isPlainObject(baseRec.days)) {
    for (const [dk, d] of Object.entries(baseRec.days)) {
      if (!isPlainObject(d)) continue
      const models = usageMap<UsageModelBucket>()
      if (isPlainObject(d.models)) {
        for (const [mk, mv] of Object.entries(d.models)) {
          if (!isPlainObject(mv)) continue
          models[mk] = {
            input: toNonNegNum(mv.input),
            output: toNonNegNum(mv.output),
            cacheRead: toNonNegNum(mv.cacheRead),
            cacheWrite: toNonNegNum(mv.cacheWrite),
            missingCacheInput: unknownCacheInput(mv),
            total: toNonNegNum(mv.total),
            calls: toNonNegNum(mv.calls),
          }
        }
      }
      const hours = Array.isArray(d.hours)
        ? Array.from({ length: 24 }, (_, h) => toNonNegNum(d.hours[h]))
        : new Array<number>(24).fill(0)
      const partial = d.partial === undefined ? 0 : toNonNegNum(d.partial)
      days[dk] = {
        calls: toNonNegNum(d.calls),
        input: toNonNegNum(d.input),
        output: toNonNegNum(d.output),
        cacheRead: toNonNegNum(d.cacheRead),
        cacheWrite: toNonNegNum(d.cacheWrite),
        missingCacheInput: unknownCacheInput(d),
        ...partial > 0 ? { partial } : {},
        total: toNonNegNum(d.total),
        hours,
        models,
      }
    }
  }

  if (isPlainObject(deltaRec.days)) {
    for (const [dk, dd] of Object.entries(deltaRec.days)) {
      if (!isPlainObject(dd)) continue
      const dst = days[dk] ?? (days[dk] = emptyDayBucket())
      dst.calls += toNonNegNum(dd.calls)
      dst.input += toNonNegNum(dd.input)
      dst.output += toNonNegNum(dd.output)
      dst.cacheRead += toNonNegNum(dd.cacheRead)
      dst.cacheWrite += toNonNegNum(dd.cacheWrite)
      dst.missingCacheInput += unknownCacheInput(dd)
      const deltaPartial = dd.partial === undefined ? 0 : toNonNegNum(dd.partial)
      if (deltaPartial > 0) dst.partial = (dst.partial ?? 0) + deltaPartial
      dst.total += toNonNegNum(dd.total)
      if (Array.isArray(dd.hours)) {
        for (let h = 0; h < 24; h += 1) {
          dst.hours[h] = numAt(dst.hours, h) + toNonNegNum(dd.hours[h])
        }
      }
      if (isPlainObject(dd.models)) {
        for (const [mk, mv] of Object.entries(dd.models)) {
          if (!isPlainObject(mv)) continue
          const dm = dst.models[mk] ?? (dst.models[mk] = emptyModelBucket())
          dm.input += toNonNegNum(mv.input)
          dm.output += toNonNegNum(mv.output)
          dm.cacheRead += toNonNegNum(mv.cacheRead)
          dm.cacheWrite += toNonNegNum(mv.cacheWrite)
          dm.missingCacheInput += unknownCacheInput(mv)
          dm.total += toNonNegNum(mv.total)
          dm.calls += toNonNegNum(mv.calls)
        }
      }
    }
  }

  return {
    sessionId: deltaRec.sessionId || baseRec.sessionId,
    updatedAt: Math.max(toNonNegNum(baseRec.updatedAt), toNonNegNum(deltaRec.updatedAt)),
    cwd: deltaRec.cwd || baseRec.cwd,
    subagent: deltaRec.subagent,
    parentSessionId: deltaRec.parentSessionId,
    calls: toNonNegNum(baseRec.calls) + toNonNegNum(deltaRec.calls),
    hasModelDetail: baseRec.hasModelDetail || deltaRec.hasModelDetail,
    usageObservation: deltaRec.usageObservation ?? baseRec.usageObservation,
    days,
  }
}

/** Recover only the unclassified remainder of a summary/legacy day; never change its totals. */
function completeDayModels(day: UsageDayBucket): Record<string, UsageModelBucket> {
  const models = usageMap<UsageModelBucket>()
  const accounted = emptyModelBucket()
  const keys = ['input', 'output', 'cacheRead', 'cacheWrite', 'total', 'calls'] as const
  for (const [id, model] of Object.entries(isPlainObject(day.models) ? day.models : {})) {
    if (!isPlainObject(model)) continue
    models[id] = model
    for (const key of keys) accounted[key] += toNonNegNum(model[key])
    accounted.missingCacheInput += unknownCacheInput(model)
  }
  const remainder = emptyModelBucket()
  for (const key of keys) remainder[key] = Math.max(0, toNonNegNum(day[key]) - accounted[key])
  remainder.missingCacheInput = Math.max(0, unknownCacheInput(day) - accounted.missingCacheInput)
  if (remainder.total > 0 || remainder.calls > 0) {
    const previous = models.unknown
    if (previous !== undefined) {
      for (const key of keys) remainder[key] += toNonNegNum(previous[key])
      remainder.missingCacheInput += unknownCacheInput(previous)
    }
    models.unknown = remainder
  }
  return models
}

/**
 * Build a 7-row x 26-column contribution heatmap ending on `nowDate`.
 * @param dayTotalsMap - Map of `YYYY-MM-DD` date keys to token totals.
 * @param nowDate - Optional reference end date.
 * @returns Ordered heatmap cells and peak daily token count.
 */
export function homeHeatGrid(dayTotalsMap: Readonly<Record<string, number>>, nowDate?: Date): HeatmapGridResult {
  const today = nowDate !== undefined ? new Date(nowDate.getTime()) : new Date()
  today.setHours(0, 0, 0, 0)
  const start = new Date(today)
  start.setDate(start.getDate() - (HOME_HEAT_WEEKS * 7 - 1))
  start.setDate(start.getDate() - start.getDay())

  const cells: HeatmapCell[] = []
  let peak = 0
  for (const cursor = new Date(start); cursor <= today; cursor.setDate(cursor.getDate() + 1)) {
    const key = homeDayKey(cursor)
    const tokens = toNum(dayTotalsMap[key])
    if (tokens > peak) peak = tokens
    cells.push({ date: key, tokens, level: 0 })
  }

  for (const cell of cells) {
    if (cell.tokens <= 0 || peak <= 0) continue
    cell.level = Math.max(1, Math.min(HOME_HEAT_STEPS, Math.ceil((cell.tokens / peak) * HOME_HEAT_STEPS)))
  }

  return { cells, peak }
}

/**
 * Aggregate cached/live session rollups for the Home Studio `Overview` & `Models` tabs.
 * @param records - Cached or live per-session rollup records.
 * @param options - Scope, active workspace path, date range, and reference date options.
 * @returns Aggregated totals, heatmap grid, model rows, and daily chart points.
 */
export function aggregateUsageRollup(
  records: readonly SessionDailyModelRollup[],
  options: {
    scope?: 'all' | 'current' | undefined
    activeCwd?: string | undefined
    rangeId?: HomeRangeId | undefined
    nowDate?: Date | undefined
  } = {},
): AggregatedUsageResult {
  const rangeId = options.rangeId ?? 'all'
  const rangeDays = RANGE_DAYS_MAP[rangeId]
  const nowDate = options.nowDate ?? new Date()
  const todayKey = homeDayKey(nowDate)
  const startKey = homeRangeStart(rangeDays, nowDate)
  const inRange = (dk: string): boolean => startKey === null || dk >= startKey
  const normalizedActiveCwd = options.scope === 'current' ? normalizeWorkspaceCwd(options.activeCwd) : ''

  const byId = new Map<string, SessionDailyModelRollup>()
  for (const r of records) {
    if (!isPlainObject(r) || typeof r.sessionId !== 'string') continue
    byId.set(r.sessionId, r)
  }

  const resolveCwd = (rec: SessionDailyModelRollup): string => {
    const ownCwd = normalizeWorkspaceCwd(rec.cwd)
    if (ownCwd !== '') return ownCwd
    let cur: SessionDailyModelRollup = rec
    for (let hop = 0; hop < 4 && typeof cur.parentSessionId === 'string' && cur.parentSessionId !== ''; hop += 1) {
      const parent = byId.get(cur.parentSessionId)
      if (parent === undefined) break
      const parentCwd = normalizeWorkspaceCwd(parent.cwd)
      if (parentCwd !== '') return parentCwd
      cur = parent
    }
    return ''
  }

  let tokens = 0
  let mainTokens = 0
  let subagentTokens = 0
  let unknownTokens = 0
  let partialSessions = 0
  let calls = 0
  let totalInput = 0
  let cacheReadTokens = 0
  let missingCacheInput = 0
  const sessionSet = new Set<string>()
  const subagentSessionSet = new Set<string>()
  const activeDaySet = new Set<string>()
  const hourCounts = new Array<number>(24).fill(0)
  const modelTotals: Record<string, {
    id: string
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    missingCacheInput: number
    tokens: number
    subagentTokens: number
    calls: number
    sessions: Set<string>
  }> = usageMap()
  const allDayTotals = usageMap<number>()
  const allDayModels = usageMap<Record<string, number>>()

  for (const rec of byId.values()) {
    if (!isPlainObject(rec) || typeof rec.sessionId !== 'string' || !isPlainObject(rec.days)) continue
    const recCwd = resolveCwd(rec)
    if (options.scope === 'current') {
      if (normalizedActiveCwd === '' || recCwd !== normalizedActiveCwd) continue
    }

    let countedSession = false
    let hasUsableDay = false
    let recordHasUsage = false
    let recordPartial = false
    for (const [dk, day] of Object.entries(rec.days)) {
      if (!isPlainObject(day) || dk > todayKey) continue
      const dayTotal = toNonNegNum(day.total)
      const dayCalls = toNonNegNum(day.calls)
      const dayPartial = toNonNegNum(day.partial)
      if (dayTotal > 0 || dayCalls > 0) hasUsableDay = true
      const dayInput = toNonNegNum(day.input)
      const dayCacheRead = toNonNegNum(day.cacheRead)
      const dayCacheWrite = toNonNegNum(day.cacheWrite)
      const dayModels = completeDayModels(day)

      allDayTotals[dk] = (allDayTotals[dk] ?? 0) + dayTotal
      if (dayModels !== null) {
        for (const [mId, mData] of Object.entries(dayModels)) {
          if (!isPlainObject(mData)) continue
          const dayMod = allDayModels[dk] ?? (allDayModels[dk] = usageMap())
          dayMod[mId] = (dayMod[mId] ?? 0) + toNonNegNum(mData.total)
        }
      }

      if (!inRange(dk)) continue
      if (dayTotal > 0 || dayCalls > 0) {
        recordHasUsage = true
        if (dayPartial > 0 || rec.usageObservation?.complete === false) recordPartial = true
        activeDaySet.add(dk)
        if (rec.subagent) {
          subagentSessionSet.add(rec.sessionId)
        } else if (!countedSession) {
          sessionSet.add(rec.sessionId)
          countedSession = true
        }
      }

      tokens += dayTotal
      if (rec.subagent) subagentTokens += dayTotal
      else mainTokens += dayTotal
      calls += dayCalls
      totalInput += dayInput + dayCacheRead + dayCacheWrite
      cacheReadTokens += dayCacheRead
      missingCacheInput += unknownCacheInput(day)

      if (Array.isArray(day.hours)) {
        for (let h = 0; h < 24; h += 1) {
          hourCounts[h] = numAt(hourCounts, h) + toNonNegNum(day.hours[h])
        }
      }

      if (dayModels !== null) {
        for (const [mId, mData] of Object.entries(dayModels)) {
          if (!isPlainObject(mData)) continue
          const entry = modelTotals[mId] ?? (modelTotals[mId] = {
            id: mId,
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            missingCacheInput: 0,
            tokens: 0,
            subagentTokens: 0,
            calls: 0,
            sessions: new Set<string>(),
          })
          const mTotal = toNonNegNum(mData.total)
          entry.input += toNonNegNum(mData.input)
          entry.output += toNonNegNum(mData.output)
          entry.cacheRead += toNonNegNum(mData.cacheRead)
          entry.cacheWrite += toNonNegNum(mData.cacheWrite)
          entry.missingCacheInput += unknownCacheInput(mData)
          entry.tokens += mTotal
          if (rec.subagent) entry.subagentTokens += mTotal
          entry.calls += toNonNegNum(mData.calls)
          if (!rec.subagent) entry.sessions.add(rec.sessionId)
        }
      }
    }

    if (!hasUsableDay) {
      const observed = rec.usageObservation?.tokens
      if (typeof observed === 'number' && Number.isSafeInteger(observed) && observed > 0
        && Number.isSafeInteger(unknownTokens + observed)) {
        unknownTokens += observed
        tokens += observed
        if (rec.subagent) {
          subagentTokens += observed
          subagentSessionSet.add(rec.sessionId)
        } else {
          mainTokens += observed
          sessionSet.add(rec.sessionId)
        }
        recordHasUsage = true
        if (rec.usageObservation?.complete === false) recordPartial = true
      }
    }
    if (recordHasUsage && recordPartial) partialSessions += 1
  }

  let bestHour = 0
  let hourSum = 0
  for (let h = 0; h < 24; h += 1) {
    const c = numAt(hourCounts, h)
    hourSum += c
    if (c > numAt(hourCounts, bestHour)) bestHour = h
  }

  const models: AggregatedModelRow[] = Object.values(modelTotals)
    .map((m) => {
      const mInp = m.input + m.cacheRead + m.cacheWrite
      return {
        id: m.id,
        input: m.input,
        output: m.output,
        cacheRead: m.cacheRead,
        cacheWrite: m.cacheWrite,
        tokens: m.tokens,
        subagentTokens: m.subagentTokens,
        cacheHitRate: mInp > 0 && m.missingCacheInput === 0 ? m.cacheRead / mInp : null,
        calls: m.calls,
        sessions: m.sessions.size,
      }
    })
    .sort((a, b) => b.tokens - a.tokens || b.calls - a.calls || a.id.localeCompare(b.id))

  const chartSpan = rangeDays > 0 ? rangeDays : HOME_CHART_DAYS
  const chartStart = homeRangeStart(chartSpan, nowDate)
  const modelDays: DailyModelPoint[] = Object.keys(allDayModels)
    .filter(dk => chartStart === null || dk >= chartStart)
    .sort()
    .map((dk) => {
      /* v8 ignore next -- dk comes from Object.keys(allDayModels) */
      const modMap = allDayModels[dk] ?? {}
      const daySum = Object.values(modMap).reduce((acc, val) => acc + val, 0)
      return { date: dk, total: daySum, models: modMap }
    })

  return {
    sessions: sessionSet.size,
    subagentSessions: subagentSessionSet.size,
    calls,
    tokens,
    mainTokens,
    subagentTokens,
    unknownTokens,
    partialSessions,
    totalInput,
    cacheReadTokens,
    cacheHitRate: totalInput > 0 && missingCacheInput === 0 ? cacheReadTokens / totalInput : null,
    activeDays: activeDaySet.size,
    peakHour: hourSum > 0 ? bestHour : null,
    topModel: models[0]?.id ?? null,
    grid: homeHeatGrid(allDayTotals, nowDate),
    models,
    modelDays,
    isEmpty: tokens === 0 && calls === 0,
  }
}

/**
 * Round up chart peak to a clean human-readable axis ceiling (`1 / 2 / 2.5 / 5 / 10`).
 * @param peak - Maximum observed data value.
 * @returns Clean upper axis bound.
 */
export function axisMax(peak: number): number {
  if (!(peak > 0) || !Number.isFinite(peak)) return 0
  const magnitude = Math.pow(10, Math.floor(Math.log(peak) / Math.LN10))
  const scaled = peak / magnitude
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10
  return step * magnitude
}

/**
 * Compute non-overlapping horizontal tick positions along a chart axis.
 * @param widths - Label widths in CSS pixels for each column.
 * @param axisWidth - Total horizontal axis width in CSS pixels.
 * @param gap - Minimum gap in CSS pixels between adjacent tick labels.
 * @param columnGap - Gap in CSS pixels between adjacent chart bars.
 * @returns Kept tick indices and left offsets.
 */
export function homeChartTicks(
  widths: readonly number[],
  axisWidth: number,
  gap = 8,
  columnGap = 2,
): Array<{ index: number; left: number }> {
  const count = widths.length
  if (count === 0 || !(axisWidth > 0)) return []
  const column = (axisWidth - columnGap * (count - 1)) / count
  if (!(column > 0)) return []

  let widest = 0
  for (const w of widths) {
    if (w > widest) widest = w
  }
  const edgeShift = Math.max(0, widest / 2 - column / 2)
  let step = 1
  while (step < count && step * (column + columnGap) < widest + gap + edgeShift) {
    step += 1
  }

  const boxes: Array<{ index: number; left: number }> = []
  for (let i = count - 1; i >= 0; i -= step) {
    const width = numAt(widths, i)
    const centre = i * (column + columnGap) + column / 2
    const left = Math.min(Math.max(centre - width / 2, 0), Math.max(axisWidth - width, 0))
    boxes.unshift({ index: i, left })
  }

  const kept: Array<{ index: number; left: number }> = []
  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const box = boxes[i]
    /* v8 ignore next -- loop index within boxes length */
    if (box === undefined) continue
    const next = kept[0]
    if (next === undefined || box.left + numAt(widths, box.index) + gap <= next.left) {
      kept.unshift(box)
    }
  }
  return kept
}

/**
 * Assign stable `--_d0..--_d9` palette slot indices (`0..9`) to model identifiers.
 * @returns Stateful mapper returning stable slot indices per model ID batch.
 */
export function createHomeModelColours(): (ids: readonly string[]) => Record<string, number> {
  const assigned = new Map<string, number>()
  const preferred = (id: string): number => {
    let h = 2166136261
    for (let i = 0; i < id.length; i += 1) {
      h = Math.imul(h ^ id.charCodeAt(i), 16777619)
    }
    return (h >>> 0) % HOME_MODEL_COLOUR_COUNT
  }

  return (ids: readonly string[]) => {
    const unique = Array.from(new Set(ids)).sort()
    const out = usageMap<number>()
    for (const id of unique) {
      const existing = assigned.get(id)
      if (existing !== undefined) {
        out[id] = existing
        continue
      }
      const used = new Set(assigned.values())
      let colour = preferred(id)
      while (used.size < HOME_MODEL_COLOUR_COUNT && used.has(colour)) {
        colour = (colour + 1) % HOME_MODEL_COLOUR_COUNT
      }
      assigned.set(id, colour)
      out[id] = colour
    }
    return out
  }
}

/**
 * Read normalized remaining quota fraction (`0..1`), or `null` when unavailable.
 * @param bucket - Raw quota window bucket.
 * @returns Validated fraction in `[0, 1]` or `null` when absent or malformed.
 */
export function quotaRemaining(bucket: UsageQuotaBucket | undefined, _nowMs = Date.now()): number | null {
  if (bucket === undefined || bucket.available === false || bucket.disabled === true) return null
  // Only the provider can report a new remaining value. A deadline/expired flag
  // alone cannot create capacity, even when a formerly exhausted window has ended.
  const raw = bucket.remaining ?? bucket.remainingFraction
  if (typeof raw === 'number') {
    const fraction = Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : null
    return fraction === null ? null : fraction === 0 ? 0 : fraction
  }
  if (typeof raw === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) {
    const fraction = Number(raw)
    if (Number.isFinite(fraction) && fraction >= 0 && fraction <= 1) return fraction === 0 ? 0 : fraction
  }
  return null
}

/**
 * Extract available `['5h' | 'weekly', UsageQuotaBucket]` pairs from a quota group.
 * @param group - Quota pool group descriptor.
 * @returns Available window/bucket pairs.
 */
export function quotaWindows(group: UsageQuotaGroup, nowMs = Date.now()): Array<readonly ['5h' | 'weekly', UsageQuotaBucket]> {
  const out: Array<readonly ['5h' | 'weekly', UsageQuotaBucket]> = []
  const w5 = group.windows?.['5h'] ?? group.fiveHour
  const ww = group.windows?.weekly ?? group.weekly
  if (w5 !== undefined && quotaRemaining(w5, nowMs) !== null) out.push(['5h', w5])
  if (ww !== undefined && quotaRemaining(ww, nowMs) !== null) out.push(['weekly', ww])
  return out
}

function parseResetMs(raw: number | string | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e11 ? raw : raw * 1000
  }
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (text === '') return NaN
    const parsed = /^\d+(?:\.\d+)?$/.test(text) ? parseResetMs(Number(text)) : Date.parse(text)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return NaN
}

/**
 * Compute linear depletion forecast for a 5h or weekly quota bucket.
 * @param bucket - Quota window bucket.
 * @param windowKey - Window duration key (`'5h'` or `'weekly'`).
 * @param nowMs - Current Unix timestamp in milliseconds.
 * @returns Linear pace forecast or `null` when bucket is unavailable.
 */
export function quotaForecast(
  bucket: UsageQuotaBucket | undefined,
  windowKey: '5h' | 'weekly',
  nowMs = Date.now(),
): QuotaWindowForecast | null {
  const rem = quotaRemaining(bucket, nowMs)
  if (rem === null) return null

  const spanMs = windowKey === 'weekly' ? 7 * 86_400 * 1000 : 5 * 3600 * 1000
  const resetMs = parseResetMs(bucket?.resetAt ?? bucket?.resetTime)

  if (!Number.isFinite(resetMs) || resetMs <= nowMs) {
    const exhausted = rem <= 0.005
    return {
      window: windowKey,
      remaining: rem,
      endRemaining: rem,
      forecastDrop: 0,
      willExhaust: exhausted,
      exhaustInMs: exhausted ? 0 : null,
      paceRatio: 0,
      status: exhausted ? 'exhaust' : rem < 1 ? 'ok' : 'idle',
      resetAtMs: Number.isFinite(resetMs) ? resetMs : null,
      resetInMs: 0,
    }
  }

  const leftMs = Math.max(0, Math.min(spanMs, resetMs - nowMs))
  const elapsedMs = Math.max(0, spanMs - leftMs)
  const used = Math.max(0, 1 - rem)
  const minSmoothMs = windowKey === 'weekly' ? 2 * 3600 * 1000 : 15 * 60 * 1000

  if (used < 0.005 || elapsedMs < 3 * 60 * 1000) {
    return {
      window: windowKey,
      remaining: rem,
      endRemaining: rem,
      forecastDrop: 0,
      willExhaust: rem <= 0.005,
      exhaustInMs: rem <= 0.005 ? 0 : null,
      paceRatio: 0,
      status: rem <= 0.005 ? 'exhaust' : 'idle',
      resetAtMs: resetMs,
      resetInMs: leftMs,
    }
  }

  const burnPerMs = used / Math.max(elapsedMs, minSmoothMs)
  const endRemaining = Math.max(0, Math.min(rem, rem - burnPerMs * leftMs))
  const forecastDrop = Math.max(0, rem - endRemaining)
  const idealUsed = elapsedMs / spanMs
  const paceRatio = idealUsed > 0.02 ? used / idealUsed : used / 0.02
  const timeToZeroMs = rem / burnPerMs
  const willExhaust = rem <= 0.01 || (timeToZeroMs < leftMs * 0.95 && used >= 0.06)

  let status: QuotaWindowForecast['status'] = 'ok'
  if (willExhaust) status = 'exhaust'
  else if (paceRatio > 1.18 && used >= 0.05) status = 'tight'
  else if (used < 0.01) status = 'idle'

  return {
    window: windowKey,
    remaining: rem,
    endRemaining,
    forecastDrop,
    willExhaust,
    exhaustInMs: Number.isFinite(timeToZeroMs) && willExhaust ? Math.max(0, Math.round(timeToZeroMs)) : null,
    paceRatio: Number(paceRatio.toFixed(2)),
    status,
    resetAtMs: resetMs,
    resetInMs: leftMs,
  }
}

/**
 * Aggregate the worst-case pace status across a quota group's windows.
 * @param group - Quota pool group descriptor.
 * @param nowMs - Current Unix timestamp in milliseconds.
 * @returns Group pace summary with primary forecast.
 */
export function groupQuotaPace(group: UsageQuotaGroup, nowMs = Date.now()): QuotaGroupPace {
  const rank: Record<QuotaWindowForecast['status'], number> = {
    exhaust: 3,
    tight: 2,
    ok: 1,
    idle: 0,
  }
  const forecasts = quotaWindows(group, nowMs)
    .map(([wk, b]) => quotaForecast(b, wk, nowMs))
    .filter((f): f is QuotaWindowForecast => f !== null)

  let primary: QuotaWindowForecast | null = null
  for (const f of forecasts) {
    if (primary === null || rank[f.status] > rank[primary.status]) {
      primary = f
    }
  }

  return {
    status: primary?.status ?? 'idle',
    primary,
    forecasts,
  }
}
