export interface ProceduralEngine {
  attach(background: HTMLCanvasElement | null, atmosphere: HTMLCanvasElement | null): void
  configure(options: Record<string, unknown>): void
  setPointer(x: number, y: number): void
  triggerRipple?(duration?: number): void
  wake?(duration?: number): void
  destroy(): void
}
export function createProceduralEngine(options: { window: Window; document: Document; onCanvasSwap?: (next: HTMLCanvasElement) => void }): ProceduralEngine
export function resolveThemeProfile(theme: string, palette?: string, preset?: string, accent?: string): Record<string, unknown>
