/** Deferred Omni interaction factory, owned by the Prism plugin lifetime. */
import { OmniController, type OmniControllerConfig } from '../runtime/omni-client.ts'

/**
 * Create the enabled Omni controller after module arrival.
 * @param config - Current enabled settings and workspace access.
 * @returns The controller owned by the requesting engine group.
 */
export function create(config: OmniControllerConfig): OmniController {
  return new OmniController(config)
}
