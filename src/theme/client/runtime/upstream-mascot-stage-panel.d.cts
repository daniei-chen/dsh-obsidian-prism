export interface MascotStageContext {
  doc?: Document
  win?: Window | null
  state?: {
    config?: Record<string, unknown>
    theme?: string
  }
  art?: {
    drawMainActor(...args: unknown[]): number
    drawMiniCrab(...args: unknown[]): number
  }
  engine?: {
    createStage(options: Record<string, unknown>): unknown
  } | null
}

export interface MascotStageOptions {
  parseRosterSpec?: (value: string) => unknown
  encodeRosterSpec?: (value: unknown) => string
  applyMascotConfig?: (ctx: MascotStageContext, value: string, options?: Record<string, unknown>) => void
  onRosterUpdated?: (value: string) => void
  inlineFallbackHost?: HTMLElement
  onDispose?: (dispose: () => void) => void
  tr?: (key: string) => string
}

export interface MascotStagePanel {
  wrap: HTMLElement
  refresh?(): void
  dispose(closeModalToo?: boolean): void
}

export function openStage(ctx: MascotStageContext, options?: MascotStageOptions): MascotStagePanel
