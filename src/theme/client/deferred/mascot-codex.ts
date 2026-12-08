/** Optional upstream panel; the owner registers this entry in the native chunk manifest. */
import createMascotCodexUi from '../runtime/upstream-mascot-codex-ui.cjs'
import type { MascotCodexDependencies, MascotCodexUi } from '../runtime/mascot-codex.ts'

/** Supply private dependencies explicitly; no window exports are created or consumed. */
export function create(dependencies: MascotCodexDependencies): MascotCodexUi {
  return createMascotCodexUi(dependencies)
}
