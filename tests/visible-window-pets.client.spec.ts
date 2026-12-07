// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ISessions, SessionFace } from '@deepseek-ai/dsh-client-runtime/client'
import { DeepyMascotController } from '../src/theme/client/runtime/deepy-mascot.ts'
import { mountDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import type { UpstreamDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'

const release: Array<() => void> = []
afterEach(() => {
  release.splice(0).forEach(dispose => dispose())
  document.body.replaceChildren(); document.documentElement.removeAttribute('data-ag-cs-win-blur')
  vi.restoreAllMocks(); vi.useRealTimers()
})

function stage() {
  let hidden = false
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 760, height: 100, left: 0, top: 500, right: 760, bottom: 600 } as DOMRect)
  document.body.innerHTML = '<div data-composer-card><div data-mascot-stage></div></div>'
  const host = document.querySelector<HTMLElement>('[data-mascot-stage]')!
  const rig = mountDualMascotStage(host, { mascot: 'quad-minis', reducedMotion: true, pauseOnBlur: false })!
  release.push(() => rig.destroy())
  return { host, rig, hide(value: boolean) { hidden = value; document.dispatchEvent(new Event('visibilitychange')) } }
}

describe('visible-window companion persistence', () => {
  it('keeps the real upstream actor canvases and tower topology through blur, and restores after actual invisibility', async () => {
    const { host, rig, hide } = stage()
    expect(rig.stackOnto('whale', 'cat')).toBe(true)
    const towers = rig.getLayoutSnapshot().towers
    const actors = [...host.querySelectorAll('[data-mascot-id]')]
    const canvases = [...host.querySelectorAll('canvas')].filter(canvas => canvas.width > 0)
    expect(canvases.length).toBeGreaterThan(0)
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve(); await Promise.resolve()
    expect(rig.getLayoutSnapshot().perf.vramReclaimed).toBe(false)
    expect(rig.getLayoutSnapshot().towers).toEqual(towers)
    expect(canvases.every(canvas => canvas.width > 0 && canvas.height > 0)).toBe(true)
    expect(actors.every(actor => host.contains(actor))).toBe(true)
    hide(true); expect(rig.getLayoutSnapshot().perf.vramReclaimed).toBe(true)
    hide(false); window.dispatchEvent(new Event('focus'))
    expect(rig.getLayoutSnapshot().perf.vramReclaimed).toBe(false)
    expect(rig.getLayoutSnapshot().towers).toEqual(towers)
  })

  it('does not ask the native controller to park on a window-blur attribute', () => {
    const { hide } = stage()
    const controller = new DeepyMascotController(document)
    release.push(() => controller.destroy())
    controller.configure({ enabled: true, mascot: 'whale', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
    controller.attach()
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    controller.syncStageState()
    expect(controller.isSleeping()).toBe(false)
    hide(true); expect(controller.isSleeping()).toBe(true)
    hide(false); expect(controller.isSleeping()).toBe(false)
  })

  it('does not reconfigure the upstream pet renderer for each unchanged streaming delta', () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 760, height: 100, left: 0, top: 500, right: 760, bottom: 600 } as DOMRect)
    document.body.innerHTML = '<main data-conversation-content data-conversation-session="conversation-a"><div data-composer-card></div></main>'

    let notifySession = () => {}
    let snapshot = {
      running: true,
      partial: { blocks: [{ kind: 'text', text: 'first token' }] },
      runningCalls: [], pending: [], promptError: null, openError: null, lastAgentError: null,
    }
    const face = {
      getSnapshot: () => snapshot,
      subscribe: (callback: () => void) => { notifySession = callback; return () => {} },
    } as unknown as SessionFace
    const sessions = {
      currentProvideInfo: { getSnapshot: () => ({ sessionId: 'conversation-a' }), subscribe: () => () => {} },
      scope: () => ({}), sessionOf: () => face,
    } as unknown as ISessions

    const controller = new DeepyMascotController(document, () => sessions, undefined, () => 'conversation-a')
    release.push(() => controller.destroy())
    controller.configure({ enabled: true, mascot: 'whale', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
    controller.attach()
    const rig = (controller as unknown as { upstreamRig: UpstreamDualMascotStage }).upstreamRig
    const setState = vi.spyOn(rig, 'setState')

    snapshot = { ...snapshot, partial: { blocks: [{ kind: 'text', text: 'many streamed tokens' }] } }
    notifySession()
    expect(setState).not.toHaveBeenCalled()

    snapshot = { ...snapshot, running: false }
    notifySession()
    expect(setState).toHaveBeenCalledOnce()
  })
})
