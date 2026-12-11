export interface LivingStage {
  seedAmbilightFromDna(dna: unknown): void
  syncAmbilightLoop(): void
  stopAmbilight(clear: boolean): void
  syncMicaLoop(options?: Record<string, unknown>): void
  stopMica(clear: boolean): void
  clearMicaCache(): void
  applyExternalMicaPixels(pixels: Uint8ClampedArray, width: number, height: number, meta: { firstInScene: boolean }): boolean
  syncAgentBreathing(signals: unknown): void
  teardownAll(releaseCanvas: boolean): void
  getStatus(): Record<string, unknown>
}
export function isEditableTarget(element: EventTarget | null): boolean
export function isPerformanceEcoMode(doc: Document, win: Window): boolean
export function isReducedMotionActive(doc: Document, win: Window): boolean
export function createLivingStageController(context: Record<string, unknown>): LivingStage
export function wrapStageBridgeForZeroBlur<T>(stage: T, context: Record<string, unknown>): T
