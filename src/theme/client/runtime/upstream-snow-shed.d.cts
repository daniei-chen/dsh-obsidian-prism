interface SnowCoverage {
  globalLoad: number
  localLoad: number
  heightFactor: number
  effectiveLoad: number
  burstLoad: number
  activeXs: readonly number[]
}

interface SnowShedController {
  trigger(overlay: Element, shell: HTMLElement, width: number, options?: { mode?: 'type' | 'burst'; caretRatio?: number }): boolean
  resize(width: number): void
  clear(): void
  getStatus(): { particleCount: number; snowLoad: number; active: boolean }
  destroy(): void
}

declare const snowShed: {
  measureSnowCoverage(overlay: Element, caretRatio?: number, customSampler?: ((overlay: Element, caretRatio?: number) => unknown) | null): SnowCoverage
  createSnowShed(options: {
    doc: Document
    win: Window
    isSuspended: () => boolean
    isLight: () => boolean
  }): SnowShedController
}

export = snowShed
