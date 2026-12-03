/** Observable actor state from the pinned upstream companion rig. */
export interface UpstreamMascotActorLayoutSnapshot {
  id: string
  pose: string
  pokeCount: number
  stackedOn: string | null
}

/** Observable actor and scheduler state from the pinned upstream companion rig. */
export interface UpstreamMascotLayoutSnapshot {
  mascot: string
  dozing: boolean
  towers: readonly unknown[]
  actors?: readonly UpstreamMascotActorLayoutSnapshot[]
  perf: {
    timerIntervalMs: number
    timerPaused: boolean
    quietPaused: boolean
    vramReclaimed: boolean
    [key: string]: unknown
  }
}

/** Mounted upstream companion stage controlled by the Harness adapter. */
export interface UpstreamDualMascotStage {
  setState(next: {
    mascot?: string
    streaming?: boolean
    hasError?: boolean
    yieldMode?: 'none' | 'peek'
    reducedMotion?: boolean
  }): void
  setHabitatPreview(mode: string): string
  refresh(): void
  getLayoutSnapshot(): UpstreamMascotLayoutSnapshot
  stackOnto(moverId: string, holderId: string): boolean
  pullFromStack(id: string, mode?: string): boolean
  poke(id?: string): void
  park(on?: boolean): void
  resume(): void
  destroy(): void
}

/**
 * Mount the pinned upstream companion stage into a Harness DOM host.
 * @param host - Connected stage host inside the native composer.
 * @param options - Mascot specification, motion policy, interaction capabilities and optional whale painter.
 * @returns The mounted stage, or `null` when the specification has no actors.
 */
export function mountDualMascotStage(
  host: HTMLElement,
  options: {
    mascot: string
    reducedMotion: boolean
    miniPileEnabled?: boolean
    keyboardAccess?: boolean
    paintWhale?: (canvas: HTMLCanvasElement, frame: { pose: string; tick: number; reducedMotion: boolean; mirror: boolean }) => void
  },
): UpstreamDualMascotStage | null
