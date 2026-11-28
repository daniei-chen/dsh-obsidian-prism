/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-prism`.
 * @module @deepseek-ai/dsh-client-ui-prism/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-prism'

/** Cordis companion plugin name. */
export const name = 'client-ui-prism-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the settings scope validates and persists the `ui-prism`
 * namespace while the theme registry publishes snapshots synchronously and
 * Prism DOM effects clean up via `ctx.effect` disposers.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
