/**
 * Environment-neutral prompt-suggester contracts shared by the client and Host.
 * Upstream behavior: RMvdesi / Obsidian Prism, GPL-3.0-only.
 */

/** Supported persisted suggester configuration version. */
export const SUGGESTER_CONFIG_VERSION = 1 as const

/** Persisted TTL bounds and fail-safe default. */
export const SUGGESTER_TTL_LIMITS = Object.freeze({
  minMinutes: 1,
  maxMinutes: 120,
  defaultMinutes: 15,
})

/** Current Host-side model override bound. */
export const SUGGESTER_MODEL_ID_MAX_LENGTH = 120

/** Persisted profile identifiers are bounded before they reach the native catalog. */
export const SUGGESTER_PROFILE_ID_MAX_LENGTH = 80

/** Request identifiers are local correlation values, never credentials or session IDs. */
export const SUGGESTER_REQUEST_ID_MAX_LENGTH = 120

let requestSequence = 0

/** Persisted shape shared by the Host service and focused config tests. */
export interface SuggesterPortableConfig {
  version: typeof SUGGESTER_CONFIG_VERSION
  enabled: boolean
  ttlMinutes: number
  activeProfileId: string
  pausedNeedsProfile?: true
  modelsByProfile: Record<string, string>
}

/** Runtime subset consumed by the client controller. */
export interface SuggesterRuntimeConfig {
  enabled?: boolean
  ttlMinutes?: number
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/** Normalize a TTL value to the persisted whole-minute range. */
export function normalizeSuggesterTtlMinutes(
  value: unknown,
  fallback: number = SUGGESTER_TTL_LIMITS.defaultMinutes,
): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  const fallbackNumeric = typeof fallback === 'number' ? fallback : Number(fallback)
  const effective = Number.isFinite(numeric)
    ? numeric
    : Number.isFinite(fallbackNumeric) ? fallbackNumeric : SUGGESTER_TTL_LIMITS.defaultMinutes
  return Math.max(
    SUGGESTER_TTL_LIMITS.minMinutes,
    Math.min(SUGGESTER_TTL_LIMITS.maxMinutes, Math.round(effective)),
  )
}

/** Trim and bound a native profile ID before using it as a persistence key. */
export function normalizeSuggesterProfileId(value: unknown): string {
  return typeof value === 'string'
    ? value.trim().slice(0, SUGGESTER_PROFILE_ID_MAX_LENGTH)
    : ''
}

/** Trim and bound a model override. */
export function normalizeSuggesterModelId(value: unknown): string {
  return typeof value === 'string'
    ? value.trim().slice(0, SUGGESTER_MODEL_ID_MAX_LENGTH)
    : ''
}

/** Trim and bound an optional request correlation ID. */
export function normalizeSuggesterRequestId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().slice(0, SUGGESTER_REQUEST_ID_MAX_LENGTH)
  return normalized === '' ? undefined : normalized
}

/** Allocate a non-secret request ID used only for cancellation and stale-result correlation. */
export function createSuggesterRequestId(): string {
  requestSequence = (requestSequence + 1) % Number.MAX_SAFE_INTEGER
  return `sg_${Date.now().toString(36)}_${requestSequence.toString(36)}`
}

/**
 * Read the public runtime subset from either the current flat Host response or
 * the upstream `{ config: ... }` envelope. Failed responses are ignored.
 */
export function readSuggesterRuntimeConfig(value: unknown): SuggesterRuntimeConfig {
  const root = asRecord(value)
  if (!root || root.ok === false) return {}
  const config = asRecord(root.config) ?? root
  const runtime: SuggesterRuntimeConfig = {}
  if (typeof config.enabled === 'boolean') runtime.enabled = config.enabled
  if (typeof config.ttlMinutes === 'number' && Number.isFinite(config.ttlMinutes)) {
    runtime.ttlMinutes = normalizeSuggesterTtlMinutes(config.ttlMinutes)
  }
  return runtime
}

/**
 * Sanitize persisted suggester settings. Unknown or malformed values fail closed
 * without touching native profile ownership.
 */
export function sanitizeSuggesterConfig(value: unknown): SuggesterPortableConfig {
  const source = asRecord(value) ?? {}
  const modelsSource = asRecord(source.modelsByProfile) ?? {}
  const modelsByProfile: Record<string, string> = {}
  for (const [rawProfileId, rawModel] of Object.entries(modelsSource)) {
    const profileId = normalizeSuggesterProfileId(rawProfileId)
    if (profileId === '' || profileId === '__proto__' || profileId === 'constructor' || profileId === 'prototype') continue
    const model = normalizeSuggesterModelId(rawModel)
    if (model !== '') modelsByProfile[profileId] = model
  }

  const rawActiveProfileId = typeof source.activeProfileId === 'string'
    ? source.activeProfileId
    : typeof source.profileId === 'string' ? source.profileId : ''
  return {
    version: SUGGESTER_CONFIG_VERSION,
    enabled: source.enabled === true,
    ttlMinutes: normalizeSuggesterTtlMinutes(source.ttlMinutes),
    activeProfileId: normalizeSuggesterProfileId(rawActiveProfileId),
    ...(source.pausedNeedsProfile === true ? { pausedNeedsProfile: true as const } : {}),
    modelsByProfile,
  }
}
