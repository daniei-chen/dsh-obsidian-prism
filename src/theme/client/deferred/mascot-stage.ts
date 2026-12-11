/** The beta.10 Star Tavern panel is loaded only after the native user opens it. */
import panel from '../runtime/upstream-mascot-stage-panel.cjs'

export type { MascotStageContext, MascotStageOptions, MascotStagePanel } from '../runtime/upstream-mascot-stage-panel.cjs'

export interface MascotStageModule {
  openStage: typeof panel.openStage
}

/** Keep the deferred module boundary explicit for the native loader. */
export function create(): MascotStageModule {
  return { openStage: panel.openStage }
}
