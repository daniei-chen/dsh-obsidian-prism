export interface UpstreamWallpaperHud {
  open(): void
  close(): void
  toggle(): boolean
  isOpen(): boolean
  setCollapsed(collapsed: boolean): void
  destroy(): void
}
export function createWallpaperHud(options: {
  window: Window
  document: Document
  client: Record<string, unknown>
  supportedFeatures?: string[]
  openStudio?: () => void
}): UpstreamWallpaperHud
