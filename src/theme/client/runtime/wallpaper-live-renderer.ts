import { callPrismApi } from './prism-api.ts'
import { createLiveSceneController, type LiveScenePixels } from './wallpaper-upstream/live-scene-stage.cjs'
import type { WallpaperLiveScene } from '../../shared/wallpaper-live-scene.ts'

/** Adapt the upstream decoder and cover to a native Host viewer lease. */
export function mountLiveWallpaper(options: {
  doc: Document
  win: Window
  stage: HTMLElement
  descriptor: WallpaperLiveScene
  cover: string
  isStreaming?: () => boolean
  isBusy?: () => boolean
  onFailure(): void
  onDnaFrame(): boolean
  onMicaPixels(pixels: Uint8ClampedArray, width: number, height: number, first: boolean): void
}) {
  const { doc, win, stage, descriptor } = options
  const viewerId = 'wpv_' + win.crypto.randomUUID().replaceAll('-', '')
  let disposed = false
  let paused = false
  let targetFps = descriptor.fps
  let pending: Promise<void> = Promise.resolve()
  let revealDeadline: number | undefined
  let keyframeRetry: number | undefined
  let sample: LiveScenePixels | null = null
  let hasFrame = false
  let retryDna = false
  const stopDeadline = () => {
    win.clearTimeout(revealDeadline)
    win.clearTimeout(keyframeRetry)
    revealDeadline = keyframeRetry = undefined
  }
  const send = (fps: number | null) => {
    pending = pending.then(async () => {
      if (disposed && fps !== null) return
      const response = await callPrismApi<{ ok?: boolean }>('/prism-api/wallpaper/rpc', {
        doc, signal: AbortSignal.timeout(3500),
        body: { action: 'live-scene-viewer', params: { sceneId: descriptor.id, viewerId, fps } },
      })
      if (!disposed && response.ok === false) options.onFailure()
    }).catch(() => { /* The Host lease expires if this window disconnects. */ })
  }
  const scene = createLiveSceneController({
    window: win, document: doc, stageEl: stage, liveScene: descriptor, viewerId, previewUrl: options.cover,
    isStreaming: options.isStreaming, isBusy: options.isBusy,
    onFirstFrame(_canvas, _sequence, pixels) {
      stopDeadline()
      hasFrame = true
      sample = pixels
      stage.dataset.prismLiveFrame = scene?.isWorkerMode() ? 'worker' : 'main'
      retryDna = !options.onDnaFrame()
    },
    onMicaPixels: (rgba, width, height, meta) => {
      options.onMicaPixels(rgba, width, height, meta.firstInScene === true)
      if (hasFrame && retryDna && rgba.length >= 16) {
        retryDna = false
        sample = { rgba, width, height }
        options.onDnaFrame()
      }
    },
    onCanvasSwap() {
      sample = null
      hasFrame = retryDna = false
      delete stage.dataset.prismLiveFrame
    },
    onControlPlayback(action, payload) {
      if (disposed || action !== 'we-scene-throttle' || typeof payload.fps !== 'number') return
      targetFps = Math.max(1, Math.min(descriptor.fps, Math.round(payload.fps)))
      if (!paused) send(targetFps)
    },
  })
  if (!scene) return null
  const sync = () => {
    scene.syncThrottle()
    send(paused ? 0 : targetFps)
    if (paused) stopDeadline()
    else if (!stage.dataset.prismLiveFrame && revealDeadline === undefined) {
      revealDeadline = win.setTimeout(options.onFailure, 12000)
    }
  }
  const onPointer = (event: PointerEvent) => {
    if (event.target instanceof Element && stage.closest('[data-prism-conversation-surface]')?.contains(event.target)) {
      scene.forwardPointer(event.clientX, event.clientY)
    }
  }
  doc.addEventListener('pointermove', onPointer, { passive: true })
  const heartbeat = win.setInterval(sync, 5000)
  return {
    get canvas() { return scene.canvas },
    get sample() { return sample },
    get hasFrame() { return hasFrame },
    isPaused: () => scene.isPaused(),
    isWorkerMode: () => scene.isWorkerMode(),
    syncThrottle: () => scene.syncThrottle(),
    switchScene(cover: string, sequence: number, workshopId: string) {
      sample = null
      hasFrame = retryDna = false
      delete stage.dataset.prismLiveFrame
      stopDeadline()
      scene.beginHotSwitch(cover, sequence, workshopId)
      sync()
      if (!paused) {
        // The replacement keyframe may arrive before the client receives the
        // selection receipt. Reopen only the stream so it sends the cached key.
        keyframeRetry = win.setTimeout(() => {
          if (!stage.dataset.prismLiveFrame && !paused) {
            scene.reconnectWithDescriptor({ ...descriptor, switchSeq: sequence, workshopId })
          }
        }, 3000)
      }
    },
    setPaused(next: boolean) {
      if (next === paused) return
      paused = next
      scene.setPaused(next)
      sync()
    },
    start: sync,
    dispose() {
      disposed = true
      win.clearInterval(heartbeat)
      stopDeadline()
      doc.removeEventListener('pointermove', onPointer)
      scene.destroy()
      stage.remove()
      send(null)
    },
  }
}
