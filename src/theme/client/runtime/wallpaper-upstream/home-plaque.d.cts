export interface HomePlaque {
  sync(): void
  unmount(): void
  resetDismissed(): void
  hasPlaque(): boolean
  getPlaqueRectRatio(): { x: number; y: number; w: number; h: number } | null
}
export function createHomePlaqueController(context: Record<string, unknown>): HomePlaque
