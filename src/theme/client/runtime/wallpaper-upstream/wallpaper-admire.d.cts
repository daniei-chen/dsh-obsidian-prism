export function createAdmireController(context: Record<string, unknown>): {
  setAdmire(active: boolean): boolean
  onDocDblClick(event: MouseEvent): void
  onDocPointerDown(): void
  handleWindowBlur(): void
  handleKeyDown(event: KeyboardEvent, key: string): boolean
  handleKeyUp(key: string): void
  cleanup(): void
}
