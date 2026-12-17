/**
 * Pure session telemetry derivation, responsive tier collapse, and formatting
 * helpers for `#ag-prism-pulse-bar` & the context popover.
 * Zero DOM dependencies; never fabricates missing quotas or telemetry metrics
 * (returns `null` / `'—'` honestly when unavailable).
 * Rate classification adapted from AG Pulse v0.9.1's rate-quality.mjs,
 * bundled with Prism beta.10. Copyright (c) 2026 AG Pulse contributors, MIT.
 * Native event visibility is paged and per-attempt usage is unavailable; see
 * docs/upstream-evidence/telemetry-rate-guard.json for the bounded mapping.
 */

import type { ConversationNode } from '@deepseek-ai/dsh-client-runtime/client'
import type { RateNode } from './native-rate-source.ts'
import type { SubagentTokenSplit } from './native-task-usage.ts'
export type { SubagentTokenSplit } from './native-task-usage.ts'

/** Responsive toolbar width thresholds matching upstream `TIER_CUTS`. */
export const TELEMETRY_TIER_CUTS = [640, 515, 450, 395, 345] as const
/** Progressive collapse bit-tokens for `data-t` on `#ag-prism-pulse-bar`. */
export const TELEMETRY_TIER_VALS = ['0', '1', '1 2', '1 2 3', '1 2 3 4', '1 2 3 4 5'] as const

/** Structural context-pressure projection read from `useProjection('contextPressure')`. */
export interface TelemetryContextPressure {
  readonly pressureTokens?: number | undefined
  readonly projectedTokens?: number | undefined
  readonly contextWindow?: number | undefined
  readonly sampledContext?: {
    readonly provider: string
    readonly model: string
    readonly contextWindow?: number | undefined
  } | undefined
}

/** The last model which actually ran; a pending selection has not sampled usage yet. */
export interface TelemetryModelSelection {
  readonly lastUsed?: { readonly provider: string; readonly model: string } | null | undefined
}

/** Prefer the current native projection while retaining older embedded-host samples. */
export function readContextPressure(pressure?: TelemetryContextPressure) {
  const capacity = pressure?.contextWindow ?? pressure?.sampledContext?.contextWindow
  const used = pressure?.projectedTokens ?? pressure?.pressureTokens
  return {
    maxTokens: typeof capacity === 'number' && Number.isFinite(capacity) && capacity > 0 ? capacity : null,
    usedTokens: typeof used === 'number' && Number.isFinite(used) && used >= 0 ? used : null,
  }
}

/** Structural context-breakdown projection read from `useProjection('contextBreakdown')`. */
export interface TelemetryContextBreakdown {
  readonly systemTokens: number
  readonly toolsTokens: number
  readonly messageTokens: number
}

/** Structural token-usage projection read from `useProjection('tokenUsage')`. */
export interface TelemetryTokenUsage {
  readonly uncachedInputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
  readonly cacheReadIncomplete?: true
}

/** Structural session-stats projection read from `useProjection('sessionStats')`. */
export interface TelemetrySessionStats {
  readonly turns: number
  readonly steps: number
  readonly llmMs: number
  readonly toolMs: number
  readonly ttftMs: number
  readonly ttftSteps: number
  readonly decodeMs: number
  readonly decodeTokens: number
}

/** Inputs to {@link deriveSessionTelemetry}. */
export interface DeriveTelemetryInput {
  readonly nodes: readonly (ConversationNode | RateNode)[]
  readonly running: boolean
  readonly contextPressure?: TelemetryContextPressure | undefined
  readonly modelSelection?: TelemetryModelSelection | undefined
  readonly contextBreakdown?: TelemetryContextBreakdown | undefined
  readonly tokenUsage?: TelemetryTokenUsage | undefined
  readonly sessionStats?: TelemetrySessionStats | undefined
  readonly subagentSplit?: SubagentTokenSplit | undefined
  readonly previousWarning?: boolean | undefined
}

/** Complete derived telemetry snapshot consumed by `PrismTelemetryBar`. */
export interface DerivedSessionTelemetry {
  readonly usedFraction: number
  readonly usedTokens: number | null
  readonly maxTokens: number | null
  readonly composition: ContextComposition | null
  readonly ttftSeconds: number | null
  readonly tps: number | null
  readonly latestTps: number | null
  /** Quality of the newest assistant observation, including missing timing/tokens. */
  readonly latestRateStatus: TelemetryRateStatus
  /** The newest measured decode window has an ambiguous timing or token scope. */
  readonly latestTpsUnreliable: boolean
  readonly latestTpsOutlier: boolean
  readonly latestTpsReasons: readonly TelemetryRateReason[]
  /** Classified windows accepted into rate averages. */
  readonly acceptedRateSampleCount: number
  /** Measured windows excluded because timing or token scope is ambiguous. */
  readonly excludedRateSampleCount: number
  /** Assistant observations without a usable decode window or token count. */
  readonly missingRateSampleCount: number
  /** Per-reason occurrence counts over classified windows; inapplicable reasons stay absent. */
  readonly rateReasonCounts: Readonly<Record<TelemetryRateReason, number>>
  /** Accepted windows that are short or statistical outliers but not rejected. */
  readonly rateWarnings: number
  readonly rateSampleCount: number
  readonly rounds: number
  readonly totalTokens: number | null
  readonly cacheHitRate: number | null
  readonly model: string
  readonly streaming: boolean
  readonly warning: boolean
  readonly critical: boolean
  readonly subagents: number
  readonly ownTokens: number | null
  readonly delegatedTokens: number | null
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function checkedCountSum(values: readonly (number | null)[]): number | null {
  let total = 0
  for (const value of values) {
    if (value === null) return null
    total += value
    if (!Number.isSafeInteger(total) || total < 0) return null
  }
  return total
}

/**
 * Detect the upstream Pulse guard for implausible sub-second decode bursts.
 * This per-sample guard also applies before a model profile has five samples.
 * The adapter below additionally uses tool blocks and correlated retry nodes.
 */
export function isShortBurstRateSample(sample: {
  readonly durationSeconds: number
  readonly ttftSeconds: number | null
  readonly tokens: number
  readonly tps: number
}): boolean {
  const { durationSeconds, ttftSeconds, tokens, tps } = sample
  if (!(durationSeconds > 0) || durationSeconds >= 1 || !(tokens > 0)) return false
  if (Number.isFinite(tps) && tps > 800) return true
  if (durationSeconds < 0.5 && typeof ttftSeconds === 'number' && Number.isFinite(ttftSeconds) && ttftSeconds > 0) {
    const total = ttftSeconds + durationSeconds
    return total > 0 && durationSeconds < total * 0.1
  }
  return false
}

export type TelemetryRateReason = 'token-scope' | 'duplicate-scope' | 'retry-scope' | 'short-tool-window' | 'short-burst' | 'short-outlier' | 'nonfinite-rate'
export type TelemetryRateStatus = 'ok' | 'unreliable' | 'missing'

export interface NativeRateSample {
  readonly durationSeconds: number
  readonly ttftSeconds: number | null
  readonly tokens: number | null
  readonly tps: number | null
  readonly profile: string | null
  readonly toolOnly: boolean
  readonly initialReasons?: readonly ('token-scope' | 'duplicate-scope' | 'retry-scope')[]
}

export interface NativeRateQuality {
  readonly reasons: readonly TelemetryRateReason[]
  readonly outlier: boolean
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const lower = sorted[middle - 1]
  const upper = sorted[middle]
  return sorted.length % 2 === 1 ? upper! : (lower! + upper!) / 2
}

/** Apply the beta.10 rate classifier to the per-request fields Native exposes. */
export function classifyNativeRateSamples(samples: readonly NativeRateSample[]): NativeRateQuality[] {
  const profiles = new Map<string, number[]>()
  for (const sample of samples) {
    if (sample.initialReasons?.length || !(sample.durationSeconds >= 1)
      || sample.tps === null || !(sample.tps > 0) || !Number.isFinite(sample.tps)
      || sample.profile === null) continue
    const rates = profiles.get(sample.profile) ?? []
    rates.push(sample.tps)
    profiles.set(sample.profile, rates)
  }

  const limits = new Map<string, number>()
  for (const [profile, rates] of profiles) {
    if (rates.length < 5) continue
    const center = median(rates)
    const mad = median(rates.map(rate => Math.abs(rate - center)))
    limits.set(profile, Math.max(center * 8, center + 12 * mad))
  }

  return samples.map(sample => {
    const reasons: TelemetryRateReason[] = [...(sample.initialReasons ?? [])]
    if (!Number.isFinite(sample.tps) && sample.durationSeconds > 0 && sample.tokens !== null) reasons.push('nonfinite-rate')
    const hasTokens = sample.tokens !== null && sample.tokens > 0
    const shortToolWindow = sample.durationSeconds > 0 && sample.durationSeconds < 1 && hasTokens
      && sample.toolOnly && sample.ttftSeconds !== null && sample.ttftSeconds >= 2
      && sample.ttftSeconds / sample.durationSeconds >= 20
    if (shortToolWindow) reasons.push('short-tool-window')
    if (!shortToolWindow && sample.tokens !== null && sample.tps !== null && isShortBurstRateSample({
      durationSeconds: sample.durationSeconds,
      ttftSeconds: sample.ttftSeconds,
      tokens: sample.tokens,
      tps: sample.tps,
    })) reasons.push('short-burst')

    const limit = sample.profile === null ? undefined : limits.get(sample.profile)
    const outlier = limit !== undefined && sample.tps !== null && sample.tps > limit
    if (outlier && sample.durationSeconds < 1 && reasons.length === 0) reasons.push('short-outlier')
    return { reasons, outlier }
  })
}

/**
 * Compute responsive collapse `data-t` attribute from toolbar container width.
 * @param widthPx - Container width in CSS pixels.
 * @returns Space-separated collapse tier token string (`'0'`..`'1 2 3 4 5'`).
 */
export function computeTelemetryTier(widthPx: number): string {
  if (!Number.isFinite(widthPx) || widthPx <= 0) return '0'
  let tier = 0
  for (let i = 0; i < TELEMETRY_TIER_CUTS.length; i += 1) {
    /* v8 ignore next -- i < TELEMETRY_TIER_CUTS.length */
    if (widthPx < (TELEMETRY_TIER_CUTS[i] ?? 0)) tier = i + 1
  }
  /* v8 ignore next -- tier is in [0, 5] */
  return TELEMETRY_TIER_VALS[tier] ?? '0'
}

interface ContextComposition {
  tokens: readonly [number, number, number]
  ratios: readonly [number, number, number]
}

/**
 * Scale the reported composition to the known occupancy while preserving each original estimate.
 * @param usedFraction - Normalized context occupancy in [0, 1].
 * @param breakdown - Harness estimates for system, messages, and tool schemas.
 * @returns Context composition, or null while there is no usable breakdown.
 */
export function deriveContextComposition(usedFraction: number, breakdown?: TelemetryContextBreakdown): ContextComposition | null {
  const used = clamp01(usedFraction)
  if (breakdown === undefined || used === 0) return null
  const { systemTokens, messageTokens, toolsTokens } = breakdown
  const tokens = [systemTokens, messageTokens, toolsTokens] as const
  if (tokens.some(count => !Number.isFinite(count) || count < 0)) return null
  const total = systemTokens + messageTokens + toolsTokens
  if (!Number.isFinite(total) || total === 0) return null
  const ratios = [systemTokens / total * used, messageTokens / total * used, toolsTokens / total * used] as const
  return { tokens, ratios }
}

/**
 * Format a token count concisely (`'—'`, `512`, `12.8k`, `1.2M`).
 * @param n - Token count or `null`/`undefined`.
 * @returns Compact token display string, or `'—'` when unavailable.
 */
export function formatTelemetryTokens(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—'
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1e3) return `${(Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`
  return String(Math.round(n))
}

/**
 * Format context occupancy to one decimal without labelling a partial window empty or full.
 * @param fraction - Context used or remaining, in `[0, 1]`.
 * @param complement - Display remaining capacity with rounding complementary to the supplied used fraction.
 * @returns Percent text; exact endpoints alone display `0%` and `100%`.
 */
export function formatContextPercent(fraction: number, complement = false): string {
  const used = clamp01(fraction)
  const value = complement ? 1 - used : used
  const roundedUsed = Math.round(used * 1000)
  const rounded = (complement ? 1000 - roundedUsed : roundedUsed) / 10
  if (rounded === 0 && value > 0) return '<0.1%'
  if (rounded === 100 && value < 1) return '>99.9%'
  return `${rounded}%`
}

/**
 * Format time-to-first-token in seconds (`'—'`, `0.42s`, `12.3s`).
 * @param seconds - TTFT in seconds, or `null`/`undefined`.
 * @returns Formatted duration string or `'—'`.
 */
export function formatTtftSeconds(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—'
  return `${seconds.toFixed(seconds < 10 ? 2 : 1)}s`
}

/**
 * Format token generation throughput (`'—'`, `48.2 tok/s`).
 * @param tps - Tokens per second, or `null`/`undefined`.
 * @returns Formatted throughput string or `'—'`.
 */
export function formatTpsRate(tps: number | null | undefined): string {
  if (typeof tps !== 'number' || !Number.isFinite(tps) || tps <= 1e-6) return '—'
  return `${tps.toFixed(1)} tok/s`
}

/**
 * Format remaining quota reset ETA (`14m`, `2h15m`, `1d3h`).
 * @param resetInMs - Milliseconds remaining until reset.
 * @param refreshingLabel - Localized label shown when `resetInMs <= 0`.
 * @returns Compact ETA string.
 */
export function formatResetEta(resetInMs: number, refreshingLabel: string): string {
  if (!Number.isFinite(resetInMs) || resetInMs <= 0) return refreshingLabel
  const sec = Math.max(1, Math.round(resetInMs / 1000))
  const d = Math.floor(sec / 86_400)
  const hr = Math.floor((sec % 86_400) / 3600)
  const mn = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}d${hr}h`
  if (hr > 0) return `${hr}h${mn}m`
  return `${Math.max(1, mn)}m`
}

/**
 * Derive live session telemetry for `#ag-prism-pulse-bar` and the context popover
 * from DSH session nodes, projections, and subagent usage rollups.
 * @param input - Snapshot nodes, projections, running state, and optional subagent split.
 * @returns Derived telemetry snapshot with `'—'`-safe `null` fallbacks for absent metrics.
 */
export function deriveSessionTelemetry(input: DeriveTelemetryInput): DerivedSessionTelemetry {
  const {
    nodes,
    running,
    contextPressure,
    modelSelection,
    contextBreakdown,
    tokenUsage,
    sessionStats,
    subagentSplit,
    previousWarning = false,
  } = input

  const sampledContext = contextPressure?.sampledContext
  const { maxTokens, usedTokens } = readContextPressure(contextPressure)
  const usedFraction = usedTokens !== null && maxTokens !== null ? clamp01(usedTokens / maxTokens) : 0

  const turns = new Set<number>()
  const retriedSteps = new Set(nodes.flatMap(node => node.kind === 'model-retry' && node.retryState === 'started'
    ? [JSON.stringify([node.turn, node.step])]
    : []))
  let latestTtftMs: number | null = null
  let latestMeasuredSample: NativeRateSample | null = null
  let missingRateSampleCount = 0
  let totalDecodeMs = 0
  let totalDecodeTokens = 0
  const rateSamples: NativeRateSample[] = []
  const identities = new Map<string, {
    readonly signature: string
    readonly sample: NativeRateSample
    readonly reasons: ('token-scope' | 'duplicate-scope' | 'retry-scope')[]
  }>()

  for (const node of nodes) {
    if (node.kind !== 'assistant') continue
    turns.add(node.turn)
    // Each assistant node supersedes the previous observation, even when its
    // timing or token count is missing and therefore cannot enter rateSamples.
    const previousLatestSample = latestMeasuredSample
    latestMeasuredSample = null

    const timing = node.timing
    if (timing !== undefined) {
      if (timing.stepStartTime !== null && timing.firstTokenTime !== null) {
        latestTtftMs = Math.max(0, timing.firstTokenTime - timing.stepStartTime)
      }
      if (timing.firstTokenTime === null) {
        missingRateSampleCount += 1
        continue
      }

      const decodeMs = Math.max(0, timing.completedTime - timing.firstTokenTime)
      if (!(decodeMs > 0)) {
        missingRateSampleCount += 1
        continue
      }
      const usage = typeof node.usage === 'object' && node.usage !== null
        ? node.usage as { outputTokens?: unknown; reasoningTokens?: unknown }
        : undefined
      const rawOut = usage?.outputTokens
      const outTok = typeof rawOut === 'number' && Number.isSafeInteger(rawOut) && rawOut >= 0 ? rawOut : null
      const rawReasoning = usage?.reasoningTokens
      const reasoningTok = typeof rawReasoning === 'number' && Number.isSafeInteger(rawReasoning) && rawReasoning >= 0
        ? rawReasoning
        : null
      const initialReasons: ('token-scope' | 'duplicate-scope' | 'retry-scope')[] = []
      if ((rawOut !== undefined && outTok === null)
        || (rawReasoning !== undefined && (reasoningTok === null || (outTok !== null && reasoningTok > outTok)))) {
        initialReasons.push('token-scope')
      }
      if (retriedSteps.has(JSON.stringify([node.turn, node.step]))) initialReasons.push('retry-scope')
      if (outTok === null && initialReasons.length === 0) {
        missingRateSampleCount += 1
        continue
      }

      const toolCalls = node.blocks?.some(block => block.kind === 'tool-call') ?? false
      const hasVisibleText = node.blocks?.some(block => block.kind === 'text' && typeof block.text === 'string' && block.text.trim() !== '') ?? false
      const provider = node.providerMetadata?.provider ?? node.requestConfig?.provider
      const model = node.providerMetadata?.model ?? node.requestConfig?.model
      const profile = provider && model ? JSON.stringify([provider, model, 'output']) : null
      const normalizedToken = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
        ? value
        : value === undefined ? null : 'invalid'
      const signature = JSON.stringify([
        normalizedToken(rawOut), normalizedToken(rawReasoning),
        decodeMs,
        timing.stepStartTime === null ? null : Math.max(0, timing.firstTokenTime - timing.stepStartTime),
        provider ?? null, model ?? null,
      ])
      if (node.identity !== undefined) {
        const previous = identities.get(node.identity)
        if (previous !== undefined) {
          if (previous.signature !== signature && !previous.reasons.includes('duplicate-scope')) {
            previous.reasons.push('duplicate-scope')
          }
          latestMeasuredSample = previousLatestSample
          continue
        }
      }
      const sample: NativeRateSample = {
        durationSeconds: decodeMs / 1000,
        ttftSeconds: timing.stepStartTime === null
          ? null
          : Math.max(0, timing.firstTokenTime - timing.stepStartTime) / 1000,
        tokens: outTok,
        tps: outTok === null ? null : outTok / (decodeMs / 1000),
        profile,
        toolOnly: toolCalls && !hasVisibleText,
        initialReasons,
      }
      if (node.identity !== undefined) identities.set(node.identity, { signature, sample, reasons: initialReasons })
      rateSamples.push(sample)
      latestMeasuredSample = sample
    } else {
      missingRateSampleCount += 1
    }
  }

  const rateQualities = classifyNativeRateSamples(rateSamples)
  const rateReasonCounts: Record<TelemetryRateReason, number> = {
    'token-scope': 0,
    'duplicate-scope': 0,
    'retry-scope': 0,
    'short-tool-window': 0,
    'short-burst': 0,
    'short-outlier': 0,
    'nonfinite-rate': 0,
  }
  let latestRateStatus: TelemetryRateStatus = 'missing'
  let latestTps: number | null = null
  let latestTpsUnreliable = false
  let latestTpsOutlier = false
  let latestTpsReasons: readonly TelemetryRateReason[] = []
  let acceptedRateSampleCount = 0
  let excludedRateSampleCount = 0
  let rateWarnings = 0
  for (let index = 0; index < rateSamples.length; index += 1) {
    const sample = rateSamples[index]!
    const quality = rateQualities[index]!
    const decodeMs = sample.durationSeconds * 1000
    const status: TelemetryRateStatus = quality.reasons.length > 0
      ? 'unreliable'
      : sample.tokens === null || !(sample.durationSeconds > 0)
        ? 'missing'
        : 'ok'
    for (const reason of quality.reasons) rateReasonCounts[reason] += 1
    if (status === 'ok') {
      acceptedRateSampleCount += 1
      if (sample.durationSeconds < 1 || quality.outlier) rateWarnings += 1
    } else if (status === 'unreliable') {
      excludedRateSampleCount += 1
    } else {
      missingRateSampleCount += 1
    }
    if (status === 'ok' && sample.tokens !== null) {
      totalDecodeMs += decodeMs
      totalDecodeTokens += sample.tokens
    }
    if (sample === latestMeasuredSample) {
      latestRateStatus = status
      latestTpsUnreliable = status === 'unreliable'
      latestTpsOutlier = quality.outlier
      latestTpsReasons = quality.reasons
      latestTps = status === 'ok' ? sample.tps : null
    }
  }
  const hasUnreliableRateSample = excludedRateSampleCount > 0

  const statsTtftMs = sessionStats !== undefined && sessionStats.ttftSteps > 0
    ? sessionStats.ttftMs / sessionStats.ttftSteps
    : null
  const ttftMs = latestTtftMs ?? statsTtftMs
  const ttftSeconds = ttftMs !== null ? ttftMs / 1000 : null

  const nodeAvgTps = totalDecodeMs > 0 && totalDecodeTokens > 0
    ? totalDecodeTokens / (totalDecodeMs / 1000)
    : null
  const avgTps = hasUnreliableRateSample
    ? null
    : sessionStats !== undefined && sessionStats.decodeMs > 0 && sessionStats.decodeTokens > 0
      ? sessionStats.decodeTokens / (sessionStats.decodeMs / 1000)
      : nodeAvgTps
  const tps = avgTps ?? latestTps

  const rawTurns = sessionStats?.turns
  const rounds =
    typeof rawTurns === 'number' && Number.isFinite(rawTurns) && rawTurns >= 0
      ? rawTurns
      : turns.size

  const uncachedInput = tokenUsage === undefined ? null : tokenCount(tokenUsage.uncachedInputTokens)
  const cacheRead = tokenUsage === undefined ? null : tokenCount(tokenUsage.cacheReadTokens)
  const cacheWrite = tokenUsage === undefined ? null : tokenCount(tokenUsage.cacheWriteTokens)
  const output = tokenUsage === undefined ? null : tokenCount(tokenUsage.outputTokens)
  const billedInput = checkedCountSum([uncachedInput, cacheRead, cacheWrite])
  const totalTokensRaw = checkedCountSum([billedInput, output])
  const totalTokens = totalTokensRaw !== null && totalTokensRaw > 0 ? totalTokensRaw : null
  const cacheHitRate = billedInput !== null && billedInput > 0 && cacheRead !== null
    && tokenUsage !== undefined && tokenUsage.cacheReadIncomplete !== true
    ? cacheRead / billedInput : null

  const warning = previousWarning ? usedFraction > 0.78 : usedFraction >= 0.8
  const critical = usedFraction >= 0.85

  return {
    usedFraction,
    usedTokens,
    maxTokens,
    composition: deriveContextComposition(usedFraction, contextBreakdown),
    ttftSeconds,
    tps,
    latestTps,
    latestRateStatus,
    latestTpsUnreliable,
    latestTpsOutlier,
    latestTpsReasons,
    acceptedRateSampleCount,
    excludedRateSampleCount,
    missingRateSampleCount,
    rateReasonCounts,
    rateWarnings,
    rateSampleCount: rateSamples.length,
    rounds,
    totalTokens,
    cacheHitRate,
    model: modelSelection?.lastUsed?.model ?? sampledContext?.model ?? '',
    streaming: running,
    warning,
    critical,
    subagents: subagentSplit?.subagents ?? 0,
    ownTokens: subagentSplit?.ownTokens ?? null,
    delegatedTokens: subagentSplit?.delegatedTokens ?? null,
  }
}
