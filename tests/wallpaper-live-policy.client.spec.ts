// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createLiveSceneController } from '../src/theme/client/runtime/wallpaper-upstream/live-scene-stage.cjs'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.useRealTimers() })

it('throttles the retained live decoder from native session and activity facts, preserving the interaction hold', async () => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  let streaming = false, busy = false
  const controls: number[] = []
  const stage = document.createElement('div'); document.body.append(stage)
  const options = {
    window, document, stageEl: stage, useWorker: false,
    liveScene: { id: 'fixture', port: 5192, token: 'synthetic', fps: 30, workshopId: '12345678', switchSeq: 1 },
    viewerId: 'wpv_fixture', previewUrl: '', isStreaming: () => streaming, isBusy: () => busy,
    WebSocketImpl: class { close() {} },
    onFirstFrame() {}, onMicaPixels() {}, onCanvasSwap() {},
    onControlPlayback(action: string, payload: { fps?: number }) { if (action === 'we-scene-throttle') controls.push(payload.fps!) },
  }
  const scene = createLiveSceneController(options)!
  try {
    streaming = true; scene.syncThrottle()
    expect(controls).toEqual([12])
    streaming = false; busy = true; scene.syncThrottle()
    expect(controls).toEqual([12])
    document.dispatchEvent(new Event('wheel'))
    busy = false; scene.syncThrottle()
    expect(controls).toEqual([12])
    await vi.advanceTimersByTimeAsync(3000)
    expect(controls).toEqual([12, 30])
    expect(document.documentElement.hasAttribute('data-ag-cs-stream-active')).toBe(false)
  } finally { scene.destroy() }
  expect(vi.getTimerCount()).toBe(0)
})
