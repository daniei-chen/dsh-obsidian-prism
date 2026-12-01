/** Content revisions for conditional writes to service-owned Prism configuration. */
import { createHmac, randomBytes } from 'node:crypto'

// A public revision must not become an offline verifier for masked endpoint or proxy credentials.
const revisionKey = randomBytes(32)

/**
 * Read an optional opaque mutation receipt identifier without echoing arbitrary request text.
 * @param payload - Settings mutation arguments.
 * @returns The UUID supplied by the caller, or undefined for an unconditional/untracked write.
 */
export function readSettingsMutationId(payload: Record<string, unknown>): string | undefined {
  return typeof payload.mutationId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(payload.mutationId)
    ? payload.mutationId : undefined
}

/**
 * Identify the complete committed configuration without including cache or request state.
 * @param config - Validated in-memory configuration, published only after durable commit.
 * @returns An opaque content revision, stable within this Host process for identical configuration.
 */
export function getSettingsRevision(config: object): string {
  const canonical = JSON.stringify(config, (_key: string, value: unknown): unknown => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
    const fields = value as Record<string, unknown>
    return Object.fromEntries(Object.keys(fields).sort().map(key => [key, fields[key]]))
  })
  return createHmac('sha256', revisionKey).update(canonical).digest('hex')
}

/**
 * Reject a stale supplied precondition without persisting or opening native UI.
 * Service owners may omit the precondition for an intentional unconditional mutation.
 * @param payload - Mutation arguments, optionally including expectedRevision.
 * @param state - Current sanitized state including its committed revision.
 * @returns A conflict with authoritative public values, or undefined when the write may proceed.
 */
export function rejectSettingsConflict(
  payload: Record<string, unknown>, state: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!Object.hasOwn(payload, 'expectedRevision') || payload.expectedRevision === state.revision) return undefined
  return { ...state, ok: false, code: 'settings-conflict', error: 'Settings changed in another window. Review your draft and save again.' }
}
