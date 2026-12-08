/** Session-scoped, in-memory bridge from native telemetry cards to optional Prism pickers. */
export interface NativePeriodicTelemetrySnapshot {
  readonly usedTokens: number | null
  readonly maxTokens: number | null
  readonly cacheHitRate: number | null
  readonly tps: number | null
}

type Registration = { readonly owner: symbol; readonly value: NativePeriodicTelemetrySnapshot }
const REGISTRY_KEY = Symbol.for('dsh-obsidian-prism.periodic-telemetry.v1')
type TelemetryWindow = Window & { [key: symbol]: Map<string, Registration> | undefined }

function registry(target: Window): Map<string, Registration> {
  const host = target as TelemetryWindow
  const records = Reflect.get(host, REGISTRY_KEY) as Map<string, Registration> | undefined
  if (records instanceof Map) return records
  const created = new Map<string, Registration>()
  Object.defineProperty(host, REGISTRY_KEY, { configurable: true, value: created })
  return created
}

/** Publish only real, already-derived native samples; values remain in memory and are scoped by session ID. */
export function publishNativePeriodicTelemetry(target: Window, sessionId: string, value: NativePeriodicTelemetrySnapshot): () => void {
  if (!sessionId) return () => {}
  const records = registry(target), owner = Symbol(sessionId)
  const safe = Object.freeze({
    usedTokens: validNonNegative(value.usedTokens), maxTokens: validPositive(value.maxTokens),
    cacheHitRate: validFraction(value.cacheHitRate), tps: validNonNegative(value.tps),
  })
  records.set(sessionId, { owner, value: safe })
  return () => { if (records.get(sessionId)?.owner === owner) records.delete(sessionId) }
}

/** Return the last native projection sample for this exact session, or null when unavailable. */
export function readNativePeriodicTelemetry(target: Window, sessionId: string | undefined): NativePeriodicTelemetrySnapshot | null {
  if (!sessionId) return null
  try { return registry(target).get(sessionId)?.value ?? null } catch { return null }
}

function validNonNegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}
function validPositive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}
function validFraction(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null
}
