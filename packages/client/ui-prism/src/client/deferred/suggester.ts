/** Deferred prompt-suggestion factory, owned by the Prism plugin lifetime. */
import { GhostSuggesterController, type GhostSuggesterConfig } from '../runtime/prompt-suggester.ts'

/**
 * Create the enabled suggester after module arrival.
 * @param config - Confirmed host settings and native session access.
 * @returns The controller owned by the requesting engine group.
 */
export function create(config: GhostSuggesterConfig): GhostSuggesterController {
  return new GhostSuggesterController(config)
}
