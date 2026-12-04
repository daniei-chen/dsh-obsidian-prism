/** Deferred conversation context-menu factory, owned by the Prism plugin lifetime. */
import { ContextMenuBtwController, type ContextMenuBtwConfig } from '../runtime/context-menu-btw.ts'

/**
 * Create the enabled context-menu controller after module arrival.
 * @param config - Current enabled settings and native host access.
 * @returns The controller owned by the requesting engine group.
 */
export function create(config: ContextMenuBtwConfig): ContextMenuBtwController {
  return new ContextMenuBtwController(config)
}
