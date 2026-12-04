// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEEPY_WHALE_ART_URL } from '../src/client/assets/deepy-whale.ts'
import { DeepyWhaleArtwork } from '../src/client/runtime/deepy-whale-art.ts'
import { DeepyMascotController } from '../src/client/runtime/deepy-mascot.ts'
import { mountDualMascotStage } from '../src/client/runtime/upstream-dual-mascot-rig.js'
import { encodePrismMascotRoster } from '../src/shared/schema.ts'

function mockContext() {
  return {
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    clearRect: vi.fn(), fillRect: vi.fn(), setTransform: vi.fn(), save: vi.fn(),
    translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), restore: vi.fn(),
    drawImage: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), fill: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D
}

describe('Deepy and the upstream companion stage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(128)
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockContext())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    delete (document as unknown as { hidden?: boolean }).hidden
  })

  it('paints the existing 2:1 Deepy asset without smoothing or changing its colors', () => {
    const context = mockContext()
    const drawImage = vi.fn()
    context.drawImage = drawImage
    const painter = new DeepyWhaleArtwork(document, vi.fn())
    painter.paint(context, { width: 80, height: 56, pose: 'stand', phase: 0, animated: false })
    const png = Buffer.from(DEEPY_WHALE_ART_URL.slice('data:image/png;base64,'.length), 'base64')
    expect(png.equals(readFileSync(resolve(process.cwd(), 'packages/client/ui-prism/src/client/assets/deepy-whale-v2.png')))).toBe(true)
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([128, 64])
    expect(png.byteLength).toBeLessThan(10_000)
    expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLImageElement), -36, -18, 72, 36)
    expect(context.imageSmoothingEnabled).toBe(false)
    painter.dispose()
  })

  it('mounts the upstream pixel whale in the resident stage and honors native habitat choices', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    document.body.append(card)
    const controller = new DeepyMascotController(document)
    try {
      controller.configure({ enabled: true, mascot: 'whale', habitat: 'crystal', motionLevel: 'off', osReducedMotion: true })
      controller.attach()
      const stage = card.querySelector<HTMLElement>('[data-prism-upstream-mascot]')!
      const actor = stage.querySelector<HTMLElement>('[data-mascot-id="whale"]')!
      const canvas = actor.querySelector('canvas')!
      const habitat = stage.querySelector<HTMLElement>('.ag-v2-habitat-prop')!
      expect(actor.getAttribute('aria-label')).toBe('DeepSeek Whale')
      expect(actor.tabIndex).toBe(0)
      expect(canvas.getAttribute('aria-hidden')).toBe('true')
      expect([canvas.width, canvas.height]).toEqual([96, 84])
      expect(habitat.getAttribute('data-habitat-mode')).toBe('crystal')
      expect(habitat.getAttribute('data-habitat-light')).toBe('prism')
      expect(habitat.style.backgroundImage).toContain('data:image/svg+xml')
      expect(vi.getTimerCount()).toBe(0)

      controller.configure({ enabled: true, mascot: 'whale', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
      expect(habitat.style.display).toBe('none')
      controller.configure({ enabled: true, mascot: 'crew', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
      expect(stage.querySelectorAll('[data-mascot-id]')).toHaveLength(3)
      expect(stage.querySelector('[data-mascot-id="whale"]')).not.toBeNull()
      expect(stage.querySelector('[data-mascot-id="cat"]')).not.toBeNull()
      expect(stage.querySelector('[data-mascot-id="clawd"]')).not.toBeNull()
      expect(stage.querySelectorAll('.ag-v2-mini-crab-canvas')).toHaveLength(3)
      expect(vi.getTimerCount()).toBe(0)

      controller.configure({ enabled: true, mascot: 'off', habitat: 'auto', motionLevel: 'off', osReducedMotion: true })
      expect(card.querySelector('.ag-cs-mascot-stage')).toBeNull()
    } finally {
      controller.destroy()
    }
    expect(vi.getTimerCount()).toBe(0)
  })

  it('updates every species and miniature switch in place without replacing surviving actors', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    document.body.append(card)
    const controller = new DeepyMascotController(document)
    const config = { enabled: true, mascot: 'whale', habitat: 'off', motionLevel: 'off', osReducedMotion: true } as const
    try {
      controller.configure(config)
      controller.attach()
      const whale = card.querySelector('[data-mascot-id="whale"]')
      controller.configure({ ...config, mascot: 'quad-minis' })
      expect(card.querySelector('[data-mascot-id="whale"]')).toBe(whale)
      expect(card.querySelectorAll('[data-mascot-id]')).toHaveLength(4)
      expect(card.querySelectorAll('.ag-v2-mini-crab-canvas')).toHaveLength(3)

      for (let mask = 0; mask < 32; mask++) {
        const roster = { c: mask & 1, k: (mask >> 1) & 1, d: (mask >> 2) & 1, w: (mask >> 3) & 1, minis: Boolean(mask & 16) }
        controller.configure({ ...config, mascot: encodePrismMascotRoster(roster) })
        for (const [species, present] of [['clawd', roster.c], ['cat', roster.k], ['dragon', roster.d], ['whale', roster.w]] as const) {
          expect(card.querySelector(`[data-mascot-id="${species}"]`) !== null, `mask ${mask}: ${species}`).toBe(Boolean(present))
        }
        expect(card.querySelectorAll('.ag-v2-mini-crab-canvas'), `mask ${mask}: minis`).toHaveLength(roster.minis ? 3 : 0)
      }
    } finally {
      controller.destroy()
    }
    expect(vi.getTimerCount()).toBe(0)
    expect(document.querySelector('[data-mascot-stage]')).toBeNull()
  })

  it('draws the official pixel whale from upstream palette cells without the Deepy image override', () => {
    const context = mockContext()
    const colors = new Set<string>()
    vi.spyOn(context, 'fillRect').mockImplementation(() => {
      if (typeof context.fillStyle === 'string') colors.add(context.fillStyle)
    })
    const drawImage = vi.spyOn(context, 'drawImage')
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    document.body.append(card)
    const controller = new DeepyMascotController(document)
    try {
      controller.configure({ enabled: true, mascot: 'whale', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
      controller.attach()
      expect(colors.has('#4e6fff')).toBe(true)
      expect(colors.has('#3450cf')).toBe(true)
      expect(colors.has('#141413')).toBe(true)
      expect(drawImage).not.toHaveBeenCalled()
    } finally {
      controller.destroy()
    }
  })

  it('moves the same actors and canvases to a replacement composer, releasing them only on unload', async () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    document.body.append(card)
    const controller = new DeepyMascotController(document)
    try {
      controller.configure({ enabled: true, mascot: 'quad-minis', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
      controller.attach()
      const oldCanvases = [...card.querySelectorAll('canvas')]
      const replacement = document.createElement('div')
      replacement.setAttribute('data-composer-card', '')
      card.replaceWith(replacement)
      await vi.advanceTimersByTimeAsync(0)
      expect(replacement.querySelectorAll('[data-mascot-id]')).toHaveLength(4)
      expect(replacement.querySelectorAll('.ag-v2-mini-crab-canvas')).toHaveLength(3)
      expect([...replacement.querySelectorAll('canvas')]).toEqual(oldCanvases)
      expect(oldCanvases.some(canvas => canvas.width > 0 && canvas.height > 0)).toBe(true)
      expect(card.querySelector('[data-mascot-stage]')).toBeNull()
      controller.destroy()
      expect(oldCanvases.every(canvas => canvas.width === 0 && canvas.height === 0)).toBe(true)
    } finally {
      controller.destroy()
    }
    expect(vi.getTimerCount()).toBe(0)
  })

  it('uses the upstream poke, keyboard, drag and stack operations for its actors', () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    const rig = mountDualMascotStage(stage, {
      mascot: 'r:c1,k1,w1+m',
      reducedMotion: true,
      miniPileEnabled: true,
      keyboardAccess: true,
    })!
    try {
      const initial = rig.getLayoutSnapshot()
      expect(initial.actors?.map(actor => actor.id)).toEqual(['cat', 'clawd', 'whale'])
      expect(stage.querySelectorAll('.ag-v2-mini-crab-canvas')).toHaveLength(3)

      const clawd = stage.querySelector<HTMLElement>('[data-mascot-id="clawd"]')!
      expect(clawd.tabIndex).toBe(0)
      clawd.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      expect(rig.getLayoutSnapshot().actors?.find(actor => actor.id === 'clawd')?.pokeCount).toBe(1)

      const beforeDrag = clawd.style.transform
      vi.advanceTimersByTime(1)
      clawd.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 40, clientY: 40, bubbles: true }))
      clawd.dispatchEvent(new MouseEvent('pointermove', { clientX: 72, clientY: 52, bubbles: true }))
      expect(clawd.style.transform).not.toBe(beforeDrag)
      clawd.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true }))
      expect(clawd.hasAttribute('data-dragging')).toBe(false)

      expect(rig.stackOnto('whale', 'clawd')).toBe(true)
      expect(rig.getLayoutSnapshot().actors?.find(actor => actor.id === 'whale')?.stackedOn).toBe('clawd')
      expect(rig.pullFromStack('whale')).toBe(true)
      expect(rig.getLayoutSnapshot().actors?.find(actor => actor.id === 'whale')?.stackedOn).toBeNull()
    } finally {
      rig.destroy()
    }
    expect(stage.querySelector('.ag-v2-mascot-actor')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reclaims upstream canvases while hidden and restores them when visible', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const rig = mountDualMascotStage(host, { mascot: 'r:w1', reducedMotion: true })!
    try {
      const canvas = host.querySelector<HTMLCanvasElement>('canvas.ag-v2-mascot-canvas')!
      expect([canvas.width, canvas.height]).toEqual([96, 84])
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
      expect([canvas.width, canvas.height]).toEqual([0, 0])
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      document.dispatchEvent(new Event('visibilitychange'))
      expect([canvas.width, canvas.height]).toEqual([96, 84])
    } finally {
      rig.destroy()
    }
    expect(vi.getTimerCount()).toBe(0)
  })
})
