// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getByRole } from '@testing-library/react'
import { PendingWait } from '@deepseek-ai/dsh-client-runtime/client'
import { conversationSnapshot } from '@deepseek-ai/dsh-client-test-runtime'
import { DEEPY_WHALE_ART_URL } from '../src/client/assets/deepy-whale.ts'
import {
  computeBounceStep, DEEPY_CANVAS_H, DEEPY_CANVAS_W, DEEPY_DOZE_AFTER_MS,
  DEEPY_PET_HOLD_MS, DEEPY_TICK_MS, DeepyMascotController, type DeepyPhysicsState,
} from '../src/client/runtime/deepy-mascot.ts'
import { DeepyWhaleArtwork } from '../src/client/runtime/deepy-whale-art.ts'


function createMock2DContext() {
  const spies = {
    clearRect: vi.fn(), fillRect: vi.fn(), setTransform: vi.fn(), save: vi.fn(),
    translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), restore: vi.fn(),
    drawImage: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), fill: vi.fn(),
  }
  return {
    imageSmoothingEnabled: true,
    fillStyle: '',
    ...spies,
    spies,
  } as unknown as CanvasRenderingContext2D & { spies: typeof spies }
}

describe('Deepy pixel whale companion and physics', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-cs-has-mascot')
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1536)
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('paints the transparent 2:1 pixel whale without distorting it', () => {
    const context = createMock2DContext()
    const painter = new DeepyWhaleArtwork(document, vi.fn())
    painter.paint(context, { width: DEEPY_CANVAS_W, height: DEEPY_CANVAS_H, pose: 'stand', phase: 0, animated: false })
    expect(DEEPY_WHALE_ART_URL.startsWith('data:image/png;base64,')).toBe(true)
    const encoded = DEEPY_WHALE_ART_URL.slice('data:image/png;base64,'.length)
    const png = Buffer.from(encoded, 'base64')
    expect(png.equals(readFileSync(resolve(process.cwd(), 'packages/client/ui-prism/src/client/assets/deepy-whale-v2.png')))).toBe(true)
    expect(png.readUInt32BE(16)).toBe(128)
    expect(png.readUInt32BE(20)).toBe(64)
    expect(png.byteLength).toBeLessThan(1024)
    expect(context.spies.drawImage).toHaveBeenCalledOnce()
    expect(context.spies.clearRect).toHaveBeenCalledWith(0, 0, DEEPY_CANVAS_W, DEEPY_CANVAS_H)
    expect(context.imageSmoothingEnabled).toBe(false)
    expect(context.spies.drawImage).toHaveBeenCalledWith(expect.any(HTMLImageElement), -36, -18, 72, 36)
    expect(context.spies.fill).not.toHaveBeenCalled()
    painter.dispose()
  })

  it('simulates ballistic drag/throw bounce physics and wall clamping', () => {
    const state: DeepyPhysicsState = {
      x: -200,
      y: -12,
      vx: -30,
      vy: -2,
      rot: 0,
      bounces: 0,
      thrown: true,
    }
    expect(computeBounceStep(state, 50)).toBe('air')
    expect(state.x).toBe(-50)
    expect(state.vx).toBeGreaterThan(0)

    state.x = 200
    state.vx = 20
    state.y = -20
    expect(computeBounceStep(state, 50)).toBe('air')
    expect(state.x).toBe(50)
    expect(state.vx).toBeLessThan(0)

    state.y = 2
    state.vy = 6
    expect(computeBounceStep(state, 50)).toBe('bounce')
    expect(state.bounces).toBe(1)

    state.y = 2
    state.vy = 1
    expect(computeBounceStep(state, 50)).toBe('landed')
    expect(state.thrown).toBe(false)
  })

  it('varies pose and streaming feedback without adding sleep decoration', () => {
    const context = createMock2DContext()
    const painter = new DeepyWhaleArtwork(document, vi.fn())
    painter.paint(context, { width: 100, height: 70, pose: 'thinking', phase: 5, animated: true })
    expect(context.spies.rotate).toHaveBeenLastCalledWith(-0.055)
    painter.paint(context, { width: 100, height: 70, pose: 'sleep', phase: 0, animated: false })
    expect(context.globalAlpha).toBe(0.85)
    expect(context.spies.fill).not.toHaveBeenCalled()
    painter.paint(context, { width: 100, height: 70, pose: 'streaming', phase: 1, animated: true })
    expect(context.spies.fill).toHaveBeenCalledOnce()
    expect(context.spies.ellipse).toHaveBeenCalledOnce()
    painter.dispose()
  })

  it('discards late artwork notifications after release', () => {
    const context = createMock2DContext()
    const ready = vi.fn()
    const painter = new DeepyWhaleArtwork(document, ready)
    painter.paint(context, { width: 100, height: 70, pose: 'stand', phase: 0, animated: false })
    const image = context.spies.drawImage.mock.calls[0]?.[0] as HTMLImageElement
    image.onload?.(new Event('load'))
    expect(ready).toHaveBeenCalledOnce()
    painter.dispose()
    image.onload?.(new Event('load'))
    expect(ready).toHaveBeenCalledOnce()
    expect(painter.paint(context, { width: 100, height: 70, pose: 'stand', phase: 0, animated: false })).toBe(false)
  })

  it('mounts inside the native composer, retains clearance markers, handles interaction, sleep, and VRAM reclaim', () => {
    const ctx2d = createMock2DContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx2d)

    const seat = document.createElement('div')
    seat.setAttribute('data-composer-seat', '')
    const approval = document.createElement('div')
    approval.setAttribute('data-approval-panel', '')
    seat.appendChild(approval)

    const stack = document.createElement('div')
    stack.setAttribute('data-composer-stack', '')
    const dock = document.createElement('div')
    dock.setAttribute('data-queue-dock', '')
    dock.appendChild(document.createElement('span'))
    const root = document.createElement('div')
    root.setAttribute('data-composer-root', '')
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    card.getBoundingClientRect = () => ({ width: 480, height: 96, left: 0, top: 0, right: 480, bottom: 96, x: 0, y: 0, toJSON: () => {} })

    root.appendChild(card)
    stack.append(dock, root)
    seat.appendChild(stack)
    document.body.appendChild(seat)

    let provideSnap: { sessionId?: string } = { sessionId: 's-1' }
    let provideCb: (() => void) | undefined
    let sessionSnap = {
      ...conversationSnapshot('s-1' as never),
      pending: [new PendingWait('question', 'r-1' as never, 's-1' as never, { questions: [{ id: 'q', question: 'Continue?' }] }, vi.fn())],
    }
    let sessionCb: (() => void) | undefined
    const sessionFace = {
      getSnapshot: () => sessionSnap,
      subscribe: (cb: () => void) => {
        sessionCb = cb
        return () => { sessionCb = undefined }
      },
    }
    const sessionsMock = {
      currentProvideInfo: {
        getSnapshot: () => provideSnap,
        subscribe: (cb: () => void) => { provideCb = cb; return () => {} },
      },
      scope: () => ({ id: 'scope-1' }),
      sessionOf: () => sessionFace,
    }

    const ctrl = new DeepyMascotController(document, () => sessionsMock as never)
    ctrl.attach()

    const stage = card.querySelector<HTMLElement>('.ag-cs-mascot-stage')!
    const actor = card.querySelector<HTMLElement>('.ag-v2-mascot-actor')!
    const canvas = card.querySelector<HTMLCanvasElement>('.ag-v2-mascot-canvas')!
    expect(stage).not.toBeNull()
    expect(stage.hasAttribute('aria-hidden')).toBe(false)
    expect(getByRole(card, 'button', { name: 'Deepy' })).toBe(actor)
    expect(stage.getAttribute('data-ag-cs-mascot-species')).toBe('whale')
    expect(card.getAttribute('data-ag-cs-mascot-anchor')).toBe('composer')
    expect(document.documentElement.getAttribute('data-ag-cs-has-mascot')).toBe('1')
    expect(dock.getAttribute('data-ag-cs-mascot-clearance')).toBe('1')
    expect(approval.getAttribute('data-ag-cs-mascot-clearance')).toBe('1')
    expect(canvas.width).toBe(DEEPY_CANVAS_W)
    expect(canvas.height).toBe(DEEPY_CANVAS_H)

    // Native pending interaction uses the existing peek pose.
    expect(stage.getAttribute('data-ag-mascot-peek')).toBe('1')
    expect(ctrl.getPose()).toBe('peek')
    approval.remove()
    sessionSnap = { ...sessionSnap, pending: [] }
    ctrl.syncStageState()
    expect(stage.hasAttribute('data-ag-mascot-peek')).toBe(false)

    // Click -> whaleSpout -> returns to stand
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 50, bubbles: true }))
    actor.dispatchEvent(new MouseEvent('pointerup', { button: 0, clientX: 100, clientY: 50, bubbles: true }))
    expect(ctrl.getPose()).toBe('whaleSpout')
    vi.advanceTimersByTime(1700)
    expect(ctrl.getPose()).toBe('stand')

    // 360ms stationary hold -> pet (must remain 'pet' after pointerup instead of overwriting with whaleSpout)
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 50, bubbles: true }))
    vi.advanceTimersByTime(DEEPY_PET_HOLD_MS + 10)
    expect(ctrl.getPose()).toBe('pet')
    actor.dispatchEvent(new MouseEvent('pointerup', { button: 0, clientX: 100, clientY: 50, bubbles: true }))
    expect(ctrl.getPose()).toBe('pet')
    vi.advanceTimersByTime(2000)
    expect(ctrl.getPose()).toBe('stand')

    // Keyboard activation
    actor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(ctrl.getPose()).toBe('whaleSpout')
    actor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    vi.advanceTimersByTime(1700)

    // Drag & throw (>= 3 throws triggers dizzy error) + pointer capture & cancel guards
    stage.getBoundingClientRect = () => ({
      width: 480, height: 84, left: 0, top: 0, right: 480, bottom: 84, x: 0, y: 0, toJSON: () => {},
    })
    Object.defineProperty(actor, 'offsetLeft', { configurable: true, value: 320 })
    Object.defineProperty(actor, 'offsetWidth', { configurable: true, value: 80 })
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 50 }))
    actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 600, clientY: 50 }))
    expect(actor.style.transform).toContain('translate3d(80px, 0px, 0)')
    actor.dispatchEvent(new MouseEvent('pointercancel', { clientX: 600, clientY: 50 }))

    actor.setPointerCapture = vi.fn(() => { throw new Error('no pointer') })
    actor.releasePointerCapture = vi.fn(() => { throw new Error('no pointer') })
    // Secondary mouse button & mismatched pointerId & pointermove before drag threshold
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 2, clientX: 100, clientY: 50 }))
    actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 102, clientY: 50 }))
    actor.dispatchEvent(new MouseEvent('pointerup', { clientX: 102, clientY: 50 }))

    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 50 }))
    actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 102, clientY: 51 }))
    actor.dispatchEvent(new MouseEvent('pointerup', { clientX: 102, clientY: 51 }))
    vi.advanceTimersByTime(1700)

    const rafQueue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    // Keyboard interaction: Space triggers whaleSpout
    actor.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    expect(ctrl.getPose()).toBe('whaleSpout')
    vi.advanceTimersByTime(1700)

    // Leftward throw (vx < -0.5 -> turnL), straight drop (|vx| <= 0.5 -> dangle), and rapid re-throw overwriting landingTimer
    for (const dx of [-60, 0]) {
      actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 40 }))
      vi.advanceTimersByTime(20)
      actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 + dx, clientY: 20 }))
      vi.advanceTimersByTime(20)
      actor.dispatchEvent(new MouseEvent('pointerup', { clientX: 100 + dx, clientY: 20 }))
      while (rafQueue.length > 0) {
        rafQueue.shift()!(performance.now())
      }
    }

    for (let t = 0; t < 3; t += 1) {
      actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 50 }))
      vi.advanceTimersByTime(20)
      actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 }))
      vi.advanceTimersByTime(20)
      actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 140, clientY: 40 }))
      vi.advanceTimersByTime(20)
      actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 141, clientY: 41 }))
      actor.dispatchEvent(new MouseEvent('pointerup', { clientX: 141, clientY: 41 }))
      while (rafQueue.length > 0) {
        const fn = rafQueue.shift()!
        fn(performance.now())
      }
      if (t === 0) vi.advanceTimersByTime(320)
    }
    vi.advanceTimersByTime(320)

    // Null 2d context fallback during frame render
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValueOnce(null)
    ctrl.triggerReaction('pet', 300)
    vi.advanceTimersByTime(400)

    // Session runtime reactions: streaming (multi-tick), thinking (multi-tick), error
    sessionSnap = { ...sessionSnap, running: true }
    sessionCb?.()
    expect(ctrl.getPose()).toBe('streaming')
    vi.advanceTimersByTime(DEEPY_TICK_MS * 2 + 20)

    const thinkEl = document.createElement('div')
    thinkEl.setAttribute('data-variant', 'think')
    thinkEl.setAttribute('data-state', 'running')
    document.body.appendChild(thinkEl)
    sessionSnap = { ...sessionSnap, partial: { turn: 1, step: 1, blocks: [{ kind: 'reasoning', text: 'Thinking' }] } }
    sessionCb?.()
    expect(ctrl.getPose()).toBe('thinking')
    vi.advanceTimersByTime(DEEPY_TICK_MS * 4 + 20)
    thinkEl.remove()

    sessionSnap = { ...sessionSnap, running: false, partial: null, lastAgentError: 'boom' }
    sessionCb?.()
    expect(ctrl.getPose()).toBe('error')
    sessionSnap = { ...sessionSnap, lastAgentError: null }
    provideSnap = {}
    const stopBtn = document.createElement('button')
    stopBtn.setAttribute('data-composer-submit', '')
    stopBtn.setAttribute('data-composer-stop', '')
    const errNode = document.createElement('div')
    errNode.setAttribute('data-state', 'error')
    card.append(stopBtn, errNode)
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('error')
    stopBtn.remove()
    errNode.remove()

    // Idle sleep after 45s
    ctrl.syncStageState()
    vi.advanceTimersByTime(DEEPY_DOZE_AFTER_MS + 500)
    expect(ctrl.getPose()).toBe('sleep')

    // Window blur -> 0fps sleep + 0x0 VRAM reclaim
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    ctrl.syncStageState()
    expect(ctrl.isSleeping()).toBe(true)
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)

    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ctrl.isSleeping()).toBe(true)

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ctrl.isSleeping()).toBe(false)
    expect(canvas.width).toBe(DEEPY_CANVAS_W)

    // Configure off -> clean unmount; destroy -> clean teardown
    ctrl.configure({ enabled: true, mascot: 'off', habitat: 'auto', motionLevel: 'ultra', osReducedMotion: false })
    expect(card.querySelector('.ag-cs-mascot-stage')).toBeNull()

    ctrl.configure({ enabled: true, mascot: 'whale', habitat: 'auto', motionLevel: 'off', osReducedMotion: true })
    expect(card.querySelector('.ag-cs-mascot-stage')).not.toBeNull()

    ctrl.configure({ enabled: true, mascot: 'whale', habitat: 'auto', motionLevel: 'ultra', osReducedMotion: false })
    expect(card.querySelector('.ag-cs-mascot-stage')).not.toBeNull()

    // Undefined scope & card outside [data-composer-root] clearance early-return
    const origScope = sessionsMock.scope
    sessionsMock.scope = (() => undefined) as never
    provideSnap = { sessionId: 's-1' }
    provideCb?.()
    sessionsMock.scope = origScope

    // Card without [data-composer-root] triggers early return, and stack with empty [data-queue-dock] skips clearance
    const orphanStack = document.createElement('div')
    orphanStack.setAttribute('data-composer-stack', '')
    const orphanCard = document.createElement('div')
    orphanCard.setAttribute('data-composer-card', '')
    orphanStack.appendChild(orphanCard)
    seat.remove()
    document.body.appendChild(orphanStack)
    ctrl.syncStageState()
    orphanStack.remove()

    const emptyDockStack = document.createElement('div')
    emptyDockStack.setAttribute('data-composer-stack', '')
    const emptyDock = document.createElement('div')
    emptyDock.setAttribute('data-queue-dock', '')
    const emptyRoot = document.createElement('div')
    emptyRoot.setAttribute('data-composer-root', '')
    const emptyCard = document.createElement('div')
    emptyCard.setAttribute('data-composer-card', '')
    emptyRoot.appendChild(emptyCard)
    emptyDockStack.append(emptyDock, emptyRoot)
    document.body.appendChild(emptyDockStack)
    ctrl.syncStageState()
    expect(emptyDock.hasAttribute('data-ag-cs-mascot-clearance')).toBe(false)
    emptyDockStack.remove()
    document.body.appendChild(seat)
    ctrl.syncStageState()

    // Sleeping triggerReaction hits drawCurrentFrame sleeping guard; wake then throw+spout active on destroy
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    ctrl.triggerReaction('whaleSpout', 400)
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))

    const actor2 = card.querySelector<HTMLElement>('.ag-v2-mascot-actor')!
    actor2.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 40, clientY: 40 }))
    vi.advanceTimersByTime(20)
    actor2.dispatchEvent(new MouseEvent('pointermove', { clientX: 120, clientY: 40 }))
    actor2.dispatchEvent(new MouseEvent('pointerup', { clientX: 120, clientY: 40 }))
    while (rafQueue.length > 0) {
      rafQueue.shift()!(performance.now())
    }
    ctrl.triggerReaction('whaleSpout', 400)

    ctrl.destroy()
    expect(card.querySelector('.ag-cs-mascot-stage')).toBeNull()
    expect(document.documentElement.hasAttribute('data-ag-cs-has-mascot')).toBe(false)

    // SSR undefined document & missing Observer fallback guards
    const ssrCtrl = new DeepyMascotController(undefined)
    ssrCtrl.attach()
    ssrCtrl.configure({ enabled: true, mascot: 'whale', habitat: 'auto', motionLevel: 'ultra', osReducedMotion: false })
    expect(ssrCtrl.isSleeping()).toBe(false)
    ssrCtrl.destroy()

    vi.stubGlobal('MutationObserver', undefined)
    vi.stubGlobal('ResizeObserver', undefined)
    vi.stubGlobal('requestAnimationFrame', undefined)
    const noObsCtrl = new DeepyMascotController(document)
    noObsCtrl.configure({ enabled: true, mascot: 'whale', habitat: 'auto', motionLevel: 'ultra', osReducedMotion: false })
    noObsCtrl.attach()
    const noObsActor = card.querySelector<HTMLElement>('.ag-v2-mascot-actor')!
    noObsActor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 40, clientY: 40 }))
    vi.advanceTimersByTime(20)
    noObsActor.dispatchEvent(new MouseEvent('pointermove', { clientX: 120, clientY: 40 }))
    noObsActor.dispatchEvent(new MouseEvent('pointerup', { clientX: 120, clientY: 40 }))
    noObsCtrl.destroy()
    vi.unstubAllGlobals()
  })
})
