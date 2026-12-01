/** Private companion names shared by manifest validation, host routes and the bundle preset. */

/**
 * Read package-local deferred factory names; paths and module ids are derived, never supplied.
 * @param subject - Package or wire row named in diagnostics.
 * @param value - Optional dsh.client.deferred value.
 * @returns Unique lowercase names, or an empty list when omitted.
 */
export function deferredNames(subject: string, value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some(name => typeof name !== 'string'
    || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) || name === 'client')) {
    throw new Error(`client-modules: ${subject} deferred must contain lowercase names without paths or the reserved name client`)
  }
  const names = value as string[]
  if (new Set(names).size !== names.length) throw new Error(`client-modules: ${subject} has duplicate deferred names`)
  return [...names]
}
