/**
 * Pure session telemetry derivation, responsive tier collapse, and formatting
 * helpers for `#ag-prism-pulse-bar` & the context popover.
 * Zero DOM dependencies; never fabricates missing quotas or telemetry metrics
 * (returns `null` / `'—'` honestly when unavailable).
 */

import type { ConversationNode } from '@deepseek-ai/dsh-client-runtime/client'
const FALLBACK_CONTEXT_WINDOW = 512_000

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

/** Subagent token attribution split derived from `UsageCollector`. */
export interface SubagentTokenSplit {
  readonly subagents: number
  readonly ownTokens: number
  readonly delegatedTokens: number
}

/** Inputs to {@link deriveSessionTelemetry}. */
export interface DeriveTelemetryInput {
  readonly nodes: readonly ConversationNode[]
  readonly running: boolean
  readonly contextPressure?: TelemetryContextPressure | undefined
  readonly contextBreakdown?: TelemetryContextBreakdown | undefined
  readonly tokenUsage?: TelemetryTokenUsage | undefined
  readonly sessionStats?: TelemetrySessionStats | undefined
  readonly subagentSplit?: SubagentTokenSplit | undefined
  readonly activeModelLabel?: string | undefined
  readonly previousWarning?: boolean | undefined
}

/** Complete derived telemetry snapshot consumed by `PrismTelemetryBar`. */
export interface DerivedSessionTelemetry {
  readonly usedFraction: number
  readonly usedTokens: number | null
  readonly maxTokens: number
  readonly ratios: readonly [number, number, number]
  readonly ttftSeconds: number | null
  readonly tps: number | null
  readonly latestTps: number | null
  readonly rounds: number
  readonly totalTokens: number | null
  readonly cacheHitRate: number | null
  readonly model: string
  readonly streaming: boolean
  readonly warning: boolean
  readonly critical: boolean
  readonly subagents: number
  readonly ownTokens: number
  readonly delegatedTokens: number
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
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

/**
 * Compute `[system, messages, tool]` layer ratios summing to `usedFraction`.
 * Prefers real `contextBreakdown` counts when available and falls back to
 * upstream `calcR` heuristics otherwise.
 * @param usedFraction - Normalized context occupancy in `[0, 1]`.
 * @param maxTokens - Context window capacity in tokens.
 * @param breakdown - Optional real token breakdown projection.
 * @param splitTiming - Optional LLM vs tool durations for fallback split.
 * @returns Normalized `[system, messages, tool]` fractions.
 */
export function calcLayerRatios(
  usedFraction: number,
  maxTokens: number,
  breakdown?: TelemetryContextBreakdown,
  splitTiming?: { modelSeconds?: number; toolSeconds?: number },
): readonly [number, number, number] {
  const t = clamp01(usedFraction)
  if (t <= 0) return [0, 0, 0]

  if (breakdown !== undefined) {
    const sys = Number.isFinite(breakdown.systemTokens) ? Math.max(0, breakdown.systemTokens) : 0
    const msg = Number.isFinite(breakdown.messageTokens) ? Math.max(0, breakdown.messageTokens) : 0
    const tool = Number.isFinite(breakdown.toolsTokens) ? Math.max(0, breakdown.toolsTokens) : 0
    const sum = sys + msg + tool
    if (Number.isFinite(sum) && sum > 0) {
      return [t * (sys / sum), t * (msg / sum), t * (tool / sum)]
    }
  }

  const cap = Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : FALLBACK_CONTEXT_WINDOW
  const sysRatio = Math.min(t * 0.34, Math.max(0.02, Math.min(0.12, 14_000 / cap)))
  const rem = Math.max(0, t - sysRatio)
  const rawMs = splitTiming?.modelSeconds ?? 0
  const rawTs = splitTiming?.toolSeconds ?? 0
  const ms = Number.isFinite(rawMs) && rawMs > 0 ? rawMs : 0
  const ts = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : 0
  const sumSec = ms + ts
  const toolShare = Number.isFinite(sumSec) && sumSec > 0.05 ? Math.max(0.16, Math.min(0.42, ts / sumSec)) : 0.24
  const toolRatio = rem * toolShare
  return [sysRatio, Math.max(0, rem - toolRatio), toolRatio]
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
    contextBreakdown,
    tokenUsage,
    sessionStats,
    subagentSplit,
    activeModelLabel,
    previousWarning = false,
  } = input

  const sampledContext = contextPressure?.sampledContext
  const rawWin = sampledContext === undefined ? contextPressure?.contextWindow : sampledContext.contextWindow
  const maxTokens =
    typeof rawWin === 'number' && Number.isFinite(rawWin) && rawWin > 0
      ? rawWin
      : FALLBACK_CONTEXT_WINDOW
  const rawUsed = contextPressure?.projectedTokens ?? contextPressure?.pressureTokens
  const usedTokens = typeof rawUsed === 'number' && Number.isFinite(rawUsed) && rawUsed >= 0 ? rawUsed : null
  const usedFraction = usedTokens !== null ? clamp01(usedTokens / maxTokens) : 0

  const turns = new Set<number>()
  let latestTtftMs: number | null = null
  let latestTps: number | null = null
  let totalTtftMs = 0
  let totalTtftSteps = 0
  let totalDecodeMs = 0
  let totalDecodeTokens = 0
  let totalLlmMs = 0
  let totalToolMs = 0
  let latestModel = ''

  for (const node of nodes) {
    if (node.kind === 'tool-result') {
      if (node.callTime !== null) totalToolMs += Math.max(0, node.time - node.callTime)
      continue
    }
    if (node.kind !== 'assistant') continue
    turns.add(node.turn)

    const modelName = node.provenance?.model ?? node.requestConfig?.model
    if (typeof modelName === 'string' && modelName.trim() !== '') {
      latestModel = modelName.trim()
    }

    const timing = node.timing
    if (timing !== undefined) {
      if (timing.stepStartTime !== null) {
        totalLlmMs += Math.max(0, timing.completedTime - timing.stepStartTime)
      }
      if (timing.stepStartTime !== null && timing.firstTokenTime !== null) {
        const ttft = Math.max(0, timing.firstTokenTime - timing.stepStartTime)
        latestTtftMs = ttft
        totalTtftMs += ttft
        totalTtftSteps += 1
      }
      const rawOut = (node.usage as { outputTokens?: unknown } | undefined)?.outputTokens
      const outTok = typeof rawOut === 'number' && Number.isFinite(rawOut) && rawOut >= 0 ? rawOut : null
      if (timing.firstTokenTime !== null && outTok !== null) {
        const decodeMs = Math.max(0, timing.completedTime - timing.firstTokenTime)
        if (decodeMs > 0) {
          latestTps = outTok / (decodeMs / 1000)
          totalDecodeMs += decodeMs
          totalDecodeTokens += outTok
        }
      }
    }
  }

  const statsTtftMs = sessionStats !== undefined && sessionStats.ttftSteps > 0
    ? sessionStats.ttftMs / sessionStats.ttftSteps
    : null
  const ttftMs = latestTtftMs ?? statsTtftMs
  const ttftSeconds = ttftMs !== null ? ttftMs / 1000 : null

  const avgTps =
    sessionStats !== undefined && sessionStats.decodeMs > 0 && sessionStats.decodeTokens > 0
      ? sessionStats.decodeTokens / (sessionStats.decodeMs / 1000)
      : totalDecodeMs > 0 && totalDecodeTokens > 0
        ? totalDecodeTokens / (totalDecodeMs / 1000)
        : null
  const tps = avgTps ?? latestTps

  const rawTurns = sessionStats?.turns
  const rounds =
    typeof rawTurns === 'number' && Number.isFinite(rawTurns) && rawTurns >= 0
      ? rawTurns
      : turns.size

  const billedInput =
    tokenUsage !== undefined
      ? tokenUsage.uncachedInputTokens + tokenUsage.cacheReadTokens + tokenUsage.cacheWriteTokens
      : 0
  const totalTokensRaw = tokenUsage !== undefined ? billedInput + tokenUsage.outputTokens : 0
  const totalTokens = totalTokensRaw > 0 ? totalTokensRaw : null
  const cacheHitRate = billedInput > 0 && tokenUsage !== undefined && tokenUsage.cacheReadIncomplete !== true
    ? tokenUsage.cacheReadTokens / billedInput : null

  const rawLlmMs = sessionStats?.llmMs ?? totalLlmMs
  const rawToolMs = sessionStats?.toolMs ?? totalToolMs
  const modelSeconds = Number.isFinite(rawLlmMs) && rawLlmMs > 0 ? rawLlmMs / 1000 : 0
  const toolSeconds = Number.isFinite(rawToolMs) && rawToolMs > 0 ? rawToolMs / 1000 : 0
  const ratios = calcLayerRatios(usedFraction, maxTokens, contextBreakdown, { modelSeconds, toolSeconds })

  const warning = previousWarning ? usedFraction > 0.78 : usedFraction >= 0.8
  const critical = usedFraction >= 0.85

  return {
    usedFraction,
    usedTokens,
    maxTokens,
    ratios,
    ttftSeconds,
    tps,
    latestTps: latestTps ?? avgTps,
    rounds,
    totalTokens,
    cacheHitRate,
    model: sampledContext?.model || activeModelLabel?.trim() || latestModel,
    streaming: running,
    warning,
    critical,
    subagents: subagentSplit?.subagents ?? 0,
    ownTokens: subagentSplit?.ownTokens ?? 0,
    delegatedTokens: subagentSplit?.delegatedTokens ?? 0,
  }
}
