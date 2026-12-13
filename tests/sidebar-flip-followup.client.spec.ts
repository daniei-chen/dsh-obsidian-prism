// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism (upstream behavior).
// Added 2026-12-12: native stable-column sidebar FLIP follow-up.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionChoreographyController, type MotionChoreographyConfig } from '../src/theme/client/runtime/motion-choreography.ts'
import type { PrismDomSubscribe } from '../src/theme/client/runtime/dom-observation.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const FILE = 'src/runtime/sidebar-motion.js'
const SHA = '88df93e42bc8f01f90e1783160d45669fab1879d72c4f59161fc0f733386e7c3'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const hasFixture = existsSync(resolve(fixture, FILE))
const requireFixture = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const cleanups: Array<() => void> = []
const config: MotionChoreographyConfig = { enabled: true, effectiveMotion: 'standard', performanceMode: 'balanced', composerRestyle: true }
let clock = 0
let nextFrame = 0
let frames: Map<number, FrameRequestCallback>

async function commit() { for (let i = 0; i < 8; i++) await Promise.resolve() }
function tick(time: number) {
  clock = time
  const callbacks = [...frames.values()]; frames.clear()
  for (const callback of callbacks) callback(time)
}

beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  document.documentElement.setAttribute('data-ag-prism-native', '1')
  for (const name of ['data-ag-cs-motion', 'data-ag-cs-ignore-rm', 'data-ag-cs-battery-saving']) document.documentElement.removeAttribute(name)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  clock = 0; frames = new Map()
  vi.spyOn(window.performance, 'now').mockImplementation(() => clock)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { const id = ++nextFrame; frames.set(id, callback); return id })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
})
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers()
  document.body.replaceChildren()
  for (const name of ['data-ag-prism-native', 'data-ag-cs-motion', 'data-ag-cs-ignore-rm', 'data-ag-cs-battery-saving']) document.documentElement.removeAttribute(name)
})

function setup(level: MotionChoreographyConfig['effectiveMotion'] = 'standard') {
  document.body.innerHTML = '<div id="frame" style="grid-template-columns: 280px minmax(0px, 1fr) minmax(0px, 0px)" data-rightbar-collapsed>'
    + '<aside><div data-sidebar-root><button data-sidebar-toggle><span>toggle</span></button></div></aside>'
    + '<main id="center"><div data-slot="main.conversation"><section data-conversation-content data-content-phase="active" data-conversation-session="native-session">'
    + '<div data-conversation-scroll><div><div data-chat-flow><div data-chat-flow-kind="user">message</div></div></div>'
    + '<div data-composer-seat><div data-composer-card><textarea>native draft</textarea><button aria-label="Send">send</button></div><canvas data-pet></canvas></div></div>'
    + '<div data-width-handle="left"></div></section></div></main><div data-rightbar-col></div><div data-side="sidebar"></div></div>'
  const frame = document.getElementById('frame')!, center = document.getElementById('center')!
  const conversation = document.querySelector<HTMLElement>('[data-conversation-content]')!
  const flow = document.querySelector<HTMLElement>('[data-chat-flow]')!, card = document.querySelector<HTMLElement>('[data-composer-card]')!
  const toggle = document.querySelector<HTMLButtonElement>('[data-sidebar-toggle]')!
  const viewport = document.querySelector<HTMLElement>('[data-conversation-scroll]')!
  const input = document.querySelector('textarea')!
  const log: string[] = []
  let sidebar = 280, width = 1440, contentWidth = 680
  const offsets = new Map<HTMLElement, number>()
  const animations: Array<{ node: HTMLElement; cancel: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>; effect: { setKeyframes: ReturnType<typeof vi.fn> }; currentTime: number; finished: Promise<unknown> }> = []
  const box = (label: string, read: () => DOMRect) => () => { log.push(`read:${label}`); return read() }
  frame.getBoundingClientRect = box('frame', () => new DOMRect(0, 0, width, 900))
  center.getBoundingClientRect = box('center', () => new DOMRect(sidebar, 0, width - sidebar, 900))
  for (const [node, label, extra] of [[flow, 'chat', 0], [card, 'composer', 32]] as const) {
    node.getBoundingClientRect = box(label, () => new DOMRect(sidebar + (width - sidebar - contentWidth - extra) / 2 + (offsets.get(node) ?? 0), 100, contentWidth + extra, 80))
    node.getAnimations = () => animations.filter(animation => animation.node === node && animation.cancel.mock.calls.length === 0) as unknown as Animation[]
    node.animate = vi.fn(() => {
      log.push(`write:animate:${label}`)
      const animation = { node,
        cancel: vi.fn(() => { log.push(`write:cancel:${label}`); offsets.delete(node) }),
        pause: vi.fn(), currentTime: 0, finished: new Promise(() => {}),
        effect: { setKeyframes: vi.fn((keyframes: Keyframe[]) => {
          log.push(`write:inverse:${label}`)
          offsets.set(node, Number.parseFloat(String(keyframes[0]!.translate)))
        }) },
      }
      animations.push(animation)
      return animation as unknown as Animation
    })
  }
  let reportFrameChange = () => {}
  const observe: PrismDomSubscribe = (interests, receive) => {
    if (interests.some(interest => interest.options.attributeFilter?.includes('data-sidebar-collapsed'))) {
      reportFrameChange = () => { void receive([{ target: frame, type: 'attributes', attributeName: 'data-sidebar-collapsed' } as MutationRecord]) }
    }
    return { active: true, update: () => {}, unsubscribe: () => {} }
  }
  const controller = new MotionChoreographyController(document, observe, undefined, () => () => {})
  cleanups.push(() => controller.destroy())
  controller.configure({ ...config, effectiveMotion: level }); controller.attach()
  const native = vi.fn(() => {
    log.push('native:toggle')
    frame.toggleAttribute('data-sidebar-collapsed')
    frame.setAttribute('data-animating', '')
    frame.style.gridTemplateColumns = `${frame.hasAttribute('data-sidebar-collapsed') ? 56 : 280}px minmax(0px, 1fr) minmax(0px, 0px)`
  })
  toggle.addEventListener('click', native)
  log.length = 0
  return { controller, frame, center, conversation, flow, card, toggle, viewport, input, native, log, animations, offsets,
    reportFrameChange: () => reportFrameChange(),
    sidebar: (value: number) => { sidebar = value }, width: (value: number) => { width = value },
    contentWidth: (value: number) => { contentWidth = value },
    click: () => { toggle.querySelector('span')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })) },
  }
}

describe('native sidebar chat/composer FLIP follow-up', () => {
  it('follows a native command without intercepting its key binding, and deduplicates a matching click and frame report', async () => {
    const ui = setup()
    ui.input.focus(); ui.input.setSelectionRange(2, 6)
    const command = new KeyboardEvent('keydown', { key: 'F8', bubbles: true, cancelable: true })
    ui.input.dispatchEvent(command)
    expect(command.defaultPrevented).toBe(false)
    const editorTimers = vi.getTimerCount()
    expect(ui.animations).toHaveLength(0)
    ui.native(); ui.reportFrameChange(); ui.reportFrameChange()
    expect(ui.animations).toHaveLength(2)
    ui.sidebar(200); tick(65)
    expect(ui.offsets.get(ui.flow)).toBeLessThan(0)
    expect(document.activeElement).toBe(ui.input)
    expect([ui.input.selectionStart, ui.input.selectionEnd]).toEqual([2, 6])
    ui.sidebar(56); tick(260)
    ui.click(); ui.reportFrameChange(); await commit(); ui.reportFrameChange()
    expect(ui.animations).toHaveLength(4)
    ui.sidebar(280); tick(520)
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
    expect(vi.getTimerCount()).toBe(editorTimers)
  })

  it.each([['Control', 'Alt', 'b'], ['F8']])('continues from the visual position when a %s shortcut reverses an in-flight transition', (...keys) => {
    const ui = setup()
    ui.native(); ui.reportFrameChange(); ui.sidebar(160); tick(70)
    const visual = ui.flow.getBoundingClientRect().left
    for (const key of keys) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: key !== 'F8', altKey: key === 'Alt' || key === 'b' })
      ui.input.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(ui.animations.every(item => !item.cancel.mock.calls.length)).toBe(true)
    ui.native(); ui.reportFrameChange()
    expect(ui.animations).toHaveLength(4)
    expect(ui.flow.getBoundingClientRect().left).toBeCloseTo(visual, 5)
    ui.sidebar(280); tick(335)
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
  })

  it.each(['modified', 'consumed'])('leaves a %s pointer toggle to the host, then follows the next independent command', async kind => {
    const ui = setup()
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: kind === 'modified' })
    if (kind === 'consumed') event.preventDefault()
    ui.toggle.dispatchEvent(event)
    ui.reportFrameChange(); await commit()
    expect(event.defaultPrevented).toBe(kind === 'consumed')
    expect(ui.native).toHaveBeenCalledOnce()
    expect(ui.animations).toHaveLength(0)
    vi.advanceTimersByTime(0); ui.sidebar(56)
    ui.native(); ui.reportFrameChange()
    expect(ui.animations).toHaveLength(2)
    ui.sidebar(280); tick(260)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves instant, covered and side-resource grid changes to Harness and retires a covered flight', () => {
    const ui = setup()
    ui.native(); ui.frame.removeAttribute('data-animating'); ui.reportFrameChange()
    ui.sidebar(56); ui.frame.removeAttribute('data-rightbar-collapsed'); ui.native(); ui.reportFrameChange()
    expect(ui.animations).toHaveLength(0)
    ui.sidebar(280); ui.frame.setAttribute('data-rightbar-collapsed', ''); ui.native(); ui.reportFrameChange()
    expect(ui.animations).toHaveLength(2)
    try {
      document.documentElement.setAttribute('data-prism-motion-occluded', '1')
      window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
      expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
      ui.sidebar(56); ui.native(); ui.reportFrameChange()
      expect(ui.animations).toHaveLength(2)
      expect(vi.getTimerCount()).toBe(0)
    } finally { document.documentElement.removeAttribute('data-prism-motion-occluded') }
  })

  it('coexists with the native focus border transition but yields to an unrelated geometry transition', async () => {
    const ui = setup()
    const transition = { transitionProperty: 'border-bottom-color', cancel: vi.fn() }
    ui.card.getAnimations = () => [transition as unknown as Animation]
    ui.click(); await commit()
    expect(ui.animations).toHaveLength(2)
    ui.sidebar(56); tick(270)
    transition.transitionProperty = 'width'
    ui.click(); await commit()
    expect(ui.animations).toHaveLength(2)
    expect(transition.cancel).not.toHaveBeenCalled()
  })

  it('waits through the capture microtask checkpoint for a trusted native grid commit', async () => {
    const ui = setup()
    ui.toggle.removeEventListener('click', ui.native)
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'eventPhase', { configurable: true, value: Event.CAPTURING_PHASE })
    ui.toggle.dispatchEvent(event)
    await commit()
    expect(ui.animations).toHaveLength(0)
    ui.native()
    tick(16)
    expect(ui.animations).toHaveLength(2)
  })

  it('batches First/Last reads before writes and applies real per-element inverse translation during native grid easing', async () => {
    const ui = setup()
    const first = ui.flow.getBoundingClientRect().left
    ui.log.length = 0; ui.click()
    expect(ui.log.slice(0, 4)).toEqual(['read:frame', 'read:chat', 'read:composer', 'native:toggle'])
    expect(ui.animations).toHaveLength(0)
    await commit()
    expect(ui.log.slice(4, 8)).toEqual(['read:chat', 'read:composer', 'read:frame', 'read:center'])
    expect(ui.animations).toHaveLength(2)
    expect(ui.animations.every(animation => animation.pause.mock.calls.length === 1 && animation.currentTime === 0)).toBe(true)
    expect(ui.frame.style.gridTemplateColumns).toContain('56px')
    expect(ui.frame.hasAttribute('data-animating')).toBe(true)
    // Native grid has moved 40px, while the independent FLIP moves each content box on its own curve.
    ui.sidebar(240); ui.log.length = 0; tick(65)
    expect(ui.log).toEqual(['read:chat', 'read:composer', 'read:frame', 'write:inverse:chat', 'write:inverse:composer'])
    expect(ui.offsets.get(ui.flow)).toBeLessThan(0)
    expect(ui.flow.getBoundingClientRect().left).toBeLessThan(first)
    expect(ui.flow.style.cssText).toBe('')
    expect(ui.card.style.cssText).toBe('')
    ui.sidebar(56); tick(260)
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['subtle', 'standard', 'ultra'] as const)('uses the upstream %s duration while native geometry settles independently', async level => {
    const ui = setup(level)
    ui.click(); await commit(); ui.sidebar(56)
    const duration = level === 'subtle' ? 180 : 260
    tick(duration - 40)
    expect(ui.animations[0]!.cancel).not.toHaveBeenCalled()
    tick(duration)
    expect(ui.animations[0]!.cancel).toHaveBeenCalledOnce()
  })

  it('captures current visual First before cancelling on rapid reversal and ignores obsolete deferred work', async () => {
    const ui = setup()
    ui.click(); await commit(); ui.sidebar(150); tick(90)
    const visual = ui.flow.getBoundingClientRect().left
    ui.log.length = 0; ui.click()
    expect(ui.log.slice(0, 5)).toEqual(['read:frame', 'read:chat', 'read:composer', 'write:cancel:chat', 'write:cancel:composer'])
    expect(ui.animations.slice(0, 2).every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
    await commit()
    expect(ui.flow.getBoundingClientRect().left).toBeCloseTo(visual, 5)
    ui.sidebar(280); tick(350)
    expect(ui.animations).toHaveLength(4)
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    ui.click(); ui.click(); await commit()
    expect(ui.animations).toHaveLength(4)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retires an acquisition destroyed before the deferred native commit and cannot revive on retained clicks', async () => {
    const ui = setup()
    ui.click(); ui.controller.destroy(); await commit()
    expect(ui.animations).toHaveLength(0)
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    ui.click(); await commit()
    expect(ui.native).toHaveBeenCalledTimes(2)
    expect(ui.animations).toHaveLength(0)
  })

  it('keeps a visible unfocused window moving and releases exact policy hooks after settle and re-enable', async () => {
    const mediaListeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', () => ({ matches: false,
      addEventListener: (_name: string, listener: () => void) => { mediaListeners.add(listener) },
      removeEventListener: (_name: string, listener: () => void) => { mediaListeners.delete(listener) },
    }))
    const ui = setup()
    ui.click(); await commit()
    expect(mediaListeners.size).toBe(1)
    window.dispatchEvent(new Event('blur'))
    expect(ui.animations[0]!.cancel).not.toHaveBeenCalled()
    ui.controller.configure({ ...config, enabled: false })
    expect(mediaListeners.size).toBe(0)
    ui.controller.configure(config)
    ui.sidebar(56); ui.click(); await commit()
    expect(mediaListeners.size).toBe(1)
    ui.sidebar(280); tick(260)
    expect(ui.animations).toHaveLength(4)
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
    expect(mediaListeners.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['width', 'frame', 'drag', 'route', 'session', 'remove', 'rightbar', 'takeover'] as const)(
    'retires effects when native %s ownership changes', async change => {
      const ui = setup(), route = location.href
      ui.click(); await commit()
      if (change === 'width') ui.contentWidth(700)
      if (change === 'frame') ui.width(1400)
      if (change === 'drag') ui.frame.setAttribute('data-dragging', '')
      if (change === 'route') history.pushState({}, '', '/sidebar-flip-other')
      if (change === 'session') ui.conversation.setAttribute('data-conversation-session', 'other')
      if (change === 'remove') ui.flow.remove()
      if (change === 'rightbar') ui.frame.removeAttribute('data-rightbar-collapsed')
      if (change === 'takeover') ui.card.setAttribute('data-conversation-composer-overlay', '')
      try {
        ui.log.length = 0; tick(20)
        expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
        expect(ui.log.some(value => value.startsWith('write:inverse'))).toBe(false)
        expect(vi.getTimerCount()).toBe(0)
      } finally { history.replaceState({}, '', route) }
    },
  )

  it.each(['beforeinput', 'input', 'compositionstart', 'keydown', 'scroll', 'pointerdown'])(
    'cancels for native %s without consuming or changing input, selection, scroll or resource nodes', async name => {
      const ui = setup()
      ui.input.focus(); ui.input.setSelectionRange(2, 6)
      const unrelatedTimers = vi.getTimerCount()
      ui.viewport.scrollTop = 123
      const canvas = document.querySelector('canvas')!, nodes = [...ui.conversation.querySelectorAll('*')]
      const native = vi.fn(); ui.input.addEventListener(name, native)
      ui.click(); await commit()
      const event = name === 'pointerdown' ? new MouseEvent(name, { bubbles: true, cancelable: true })
        : name === 'keydown' ? new KeyboardEvent(name, { key: 'a', bubbles: true, cancelable: true })
          : new Event(name, { bubbles: true, cancelable: true })
      ui.input.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
      expect(native).toHaveBeenCalledOnce()
      expect(ui.input.value).toBe('native draft')
      expect([ui.input.selectionStart, ui.input.selectionEnd]).toEqual([2, 6])
      expect(document.activeElement).toBe(ui.input)
      expect(ui.viewport.scrollTop).toBe(123)
      expect(document.querySelector('canvas')).toBe(canvas)
      expect([...ui.conversation.querySelectorAll('*')]).toEqual(nodes)
      expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
      expect(vi.getTimerCount()).toBe(unrelatedTimers)
    },
  )

  it.each(['disable', 'off', 'destroy', 'resize', 'hidden', 'deadline'] as const)('cleans all effects/frames/policy hooks on %s', async action => {
    const ui = setup(); ui.click(); await commit()
    if (action === 'disable') ui.controller.configure({ ...config, enabled: false })
    if (action === 'off') ui.controller.configure({ ...config, effectiveMotion: 'off' })
    if (action === 'destroy') { ui.controller.destroy(); ui.controller.destroy() }
    if (action === 'resize') window.dispatchEvent(new Event('resize'))
    if (action === 'hidden') document.dispatchEvent(new Event('visibilitychange'))
    if (action === 'deadline') vi.advanceTimersByTime(650)
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    const count = ui.animations.length
    tick(900); await commit()
    expect(ui.animations).toHaveLength(count)
    expect(ui.frame.style.gridTemplateColumns).toContain('56px')
  })

  it.each(['off', 'battery', 'system'] as const)('respects %s reduced motion and cancels a live flight on policy change', async kind => {
    const ui = setup()
    if (kind === 'off') document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    if (kind === 'battery') document.documentElement.setAttribute('data-ag-cs-battery-saving', '1')
    if (kind === 'system') vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    ui.click(); await commit()
    expect(ui.native).toHaveBeenCalledOnce()
    expect(ui.animations).toHaveLength(0)
    for (const name of ['data-ag-cs-motion', 'data-ag-cs-battery-saving']) document.documentElement.removeAttribute(name)
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    ui.sidebar(56); ui.click(); await commit()
    expect(ui.animations).toHaveLength(2)
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    window.dispatchEvent(new Event('ag-prism-rm-change'))
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('allows the native ignore-OS flag, but never ignores explicit off or battery policy', async () => {
    const ui = setup()
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    document.documentElement.setAttribute('data-ag-cs-ignore-rm', '1')
    ui.click(); await commit()
    expect(ui.animations).toHaveLength(2)
    document.documentElement.setAttribute('data-ag-cs-battery-saving', '1')
    await commit()
    expect(ui.animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
  })

  it.each(['drawer', 'narrow', 'multiple', 'no-native', 'foreign-motion', 'no-waapi', 'consumed', 'no-change', 'no-room', 'hidden'] as const)(
    'retains native behavior without a fallback animation for %s', async reason => {
      const ui = setup()
      if (reason === 'drawer') ui.frame.setAttribute('data-sidebar-drawer', '')
      if (reason === 'narrow') ui.width(900)
      if (reason === 'multiple') ui.center.append(ui.conversation.cloneNode(true))
      if (reason === 'no-native') document.documentElement.removeAttribute('data-ag-prism-native')
      if (reason === 'foreign-motion') ui.card.style.translate = '8px 0px'
      if (reason === 'no-waapi') ui.card.animate = undefined as never
      if (reason === 'consumed') ui.toggle.addEventListener('click', event => { event.preventDefault() })
      if (reason === 'no-change') ui.toggle.removeEventListener('click', ui.native)
      if (reason === 'no-room') ui.contentWidth(1400)
      if (reason === 'hidden') vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      ui.click(); await commit()
      expect(ui.animations).toHaveLength(0)
      expect(frames.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  it('cleans partial acquisition when WAAPI throws and preserves unrelated animations', async () => {
    const ui = setup()
    ui.card.animate = vi.fn(() => { throw new Error('unavailable compositor') })
    ui.click(); await commit()
    expect(ui.animations).toHaveLength(1)
    expect(ui.animations[0]!.cancel).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    const unrelated = { cancel: vi.fn() }
    ui.card.getAnimations = () => [unrelated as unknown as Animation]
    ui.sidebar(56); ui.click(); await commit()
    expect(ui.animations).toHaveLength(1)
    expect(unrelated.cancel).not.toHaveBeenCalled()
  })
})

describe.skipIf(!hasFixture && !requireFixture)('pinned sidebar source and follow-up evidence', () => {
  function rawSource() {
    const raw = execFileSync('git', ['-C', fixture, 'show', `${PIN}:${FILE}`], { encoding: null })
    expect(createHash('sha256').update(raw).digest('hex')).toBe(SHA)
    expect(raw.equals(readFileSync(resolve(fixture, FILE)))).toBe(true)
    return raw
  }
  it('executes the actual upstream stable-column FLIP as a bounded timing/translation oracle', async () => {
    const raw = rawSource(), calls: Array<{ frames: Keyframe[]; options: KeyframeAnimationOptions }> = []
    document.body.innerHTML = '<div data-testid="sidebar-split"><div><div id="inner"></div></div><div></div><main>'
      + '<div data-testid="pane-titlebar-toolbar"><div><span>title</span></div><span>actions</span></div>'
      + '<div data-testid="conversation-view"><div><div id="chat"></div></div><div><div><div data-testid="agent-input-box"></div></div></div></div>'
      + '<button data-testid="sidebar-toggle">toggle</button></main></div>'
    const split = document.querySelector<HTMLElement>('[data-testid="sidebar-split"]')!
    const main = split.lastElementChild!, conv = main.querySelector('[data-testid="conversation-view"]')!
    conv.firstElementChild!.setAttribute('data-testid', 'autoscroll-viewport')
    const toolbar = main.querySelector('[data-testid="pane-titlebar-toolbar"]')!
    // Upstream expects toolbar inside a header with title and trailing action seats.
    const header = document.createElement('header'); toolbar.replaceWith(header); header.append(toolbar)
    const action = document.createElement('span'); header.append(action)
    let shifted = false
    split.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900)
    for (const node of [split.firstElementChild!.firstElementChild!, split.children[1]!, document.getElementById('chat')!, conv.lastElementChild!.firstElementChild!, toolbar.firstElementChild!, action]) {
      const element = node as HTMLElement
      element.getBoundingClientRect = () => new DOMRect(shifted ? 400 : 500, 0, element.id === 'inner' ? 280 : element === split.children[1] ? 4 : 680, 80)
      element.animate = vi.fn((frames, options) => {
        calls.push({ frames: frames as Keyframe[], options: options as KeyframeAnimationOptions })
        return { finished: new Promise(() => {}), cancel: vi.fn() } as unknown as Animation
      })
    }
    const module = { exports: {} as { create(doc: Document, win: Window, getConfig: () => object): { destroy(): void } } }
    runInNewContext(raw.toString(), { module }, { timeout: 1000 })
    const original = module.exports.create(document, window, () => ({ motionLevel: 'subtle' }))
    cleanups.push(() => original.destroy())
    const button = main.querySelector('button')!
    button.addEventListener('click', () => { shifted = true })
    button.click(); await commit()
    expect(calls.length).toBeGreaterThanOrEqual(2)
    expect(calls.every(call => call.options.duration === 180 && call.options.easing === 'cubic-bezier(.22,1,.36,1)')).toBe(true)
    expect(calls[0]!.frames).toEqual([{ translate: '100px 0' }, { translate: '0 0' }])
    original.destroy()
    expect(document.querySelector('[data-ag-sidebar-motion]')).toBeNull()
  })

  it('verifies raw bytes and all 98 lines in continuous independently hashed follow-up segments', () => {
    const raw = rawSource()
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/sidebar-flip-followup.json'), 'utf8'))
    expect(review).toMatchObject({ upstreamCommit: PIN, completeParity: false })
    const source = review.sourceFiles[0]
    expect(source).toMatchObject({ file: FILE, bytes: 5921, lines: 98, sha256: SHA })
    const lines = raw.toString().split('\n'); if (lines.at(-1) === '') lines.pop()
    let next = 1
    for (const segment of source.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const file of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(file)), file).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(99)
  })
})
