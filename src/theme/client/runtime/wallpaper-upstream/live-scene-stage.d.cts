import type { WallpaperLiveScene } from '../../../shared/wallpaper-live-scene.ts'

interface LiveSceneController {
  readonly canvas: HTMLCanvasElement
  isWorkerMode(): boolean
  isPaused(): boolean
  syncThrottle(): boolean
  setPaused(paused: boolean): boolean
  forwardPointer(x: number, y: number): boolean
  beginHotSwitch(cover: string, sequence: number, workshopId: string): boolean
  reconnectWithDescriptor(descriptor: WallpaperLiveScene): boolean
  destroy(): void
}

export interface LiveScenePixels {
  rgba: Uint8ClampedArray
  width: number
  height: number
}

export function createLiveSceneController(options: {
  window: Window
  document: Document
  stageEl: HTMLElement
  liveScene: WallpaperLiveScene
  viewerId: string
  previewUrl: string
  isStreaming?: () => boolean
  isBusy?: () => boolean
  onFirstFrame(canvas: HTMLCanvasElement, sequence: number, sample: LiveScenePixels | null): void
  onMicaPixels(pixels: Uint8ClampedArray, width: number, height: number, meta: { firstInScene?: boolean }): void
  onCanvasSwap(canvas: HTMLCanvasElement): void
  onControlPlayback(action: string, payload: { fps?: number }): void
}): LiveSceneController | null
