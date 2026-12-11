export interface WallpaperImageCompanions {
  companionFgUrl?: string
  companionDepthUrl?: string
}
export interface StageBridge {
  attachStaticImage(image: HTMLImageElement, spec?: WallpaperImageCompanions): boolean
  attachDaylightBlindsMaster(onFallback2D?: () => void): boolean
  syncVisualState(options: Record<string, unknown>): void
  syncLifecycle(paused: boolean): void
  syncDepthSandwich(force: boolean): Record<string, unknown>
  setTheaterAct(act: string): void
  setPointer(x: number, y: number): void
  resize(): void
  teardownAll(): void
  isWebglActive(): boolean
  isMasterActive(): boolean
  getDepthSandwichState(): Record<string, unknown>
}
export function createStageBridgeController(context: Record<string, unknown>): StageBridge
