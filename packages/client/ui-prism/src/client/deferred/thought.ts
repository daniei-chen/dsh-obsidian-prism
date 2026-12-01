/** Deferred translation factory, owned by the Prism plugin lifetime. */
import { ThoughtTranslatorController, type ThoughtTranslatorConfig } from '../runtime/thought-translator.ts'

/**
 * Create the enabled translator after module arrival.
 * @param config - Current translation settings and native host access.
 * @returns The controller owned by the requesting engine group.
 */
export function create(config: ThoughtTranslatorConfig): ThoughtTranslatorController {
  return new ThoughtTranslatorController(config)
}
