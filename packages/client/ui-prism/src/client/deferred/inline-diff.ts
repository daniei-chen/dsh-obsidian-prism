/** Deferred inline-diff factory, owned by the Prism plugin lifetime. */
import { InlineDiffController, type InlineDiffControllerConfig } from '../runtime/inline-diff-client.ts'

/**
 * Create the enabled inline-diff controller after module arrival.
 * @param config - Current enabled settings and workspace access.
 * @returns The controller owned by the requesting engine group.
 */
export function create(config: InlineDiffControllerConfig): InlineDiffController {
  return new InlineDiffController(config)
}
