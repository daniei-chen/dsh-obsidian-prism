// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getByRole } from '@testing-library/react'
import { PendingWait, type ConversationSnapshot, type ISessions, type SessionFace, type SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { conversationSnapshot } from '@deepseek-ai/dsh-client-test-runtime'
import {
  DEEPY_CANVAS_H, DEEPY_CANVAS_W, DEEPY_DOZE_AFTER_MS, DEEPY_TICK_MS,
  DeepyMascotController, type DeepyMascotConfig,
} from '../src/client/runtime/deepy-mascot.ts'

const controllers: DeepyMascotController[] = []
const ANIMATED: DeepyMascotConfig = { enabled: true, mascot: 'whale', habitat: 'auto', motionLevel: 'ultra', osReducedMotion: false }

function nativeSession(id: string, initial: Partial<ConversationSnapshot> = {}) {
  let snapshot = { ...conversationSnapshot(id as SessionId), ...initial }
  const published = (value: ConversationSnapshot) => new Proxy(value, {
    get(target, property) {
      if (['nodes', 'chat', 'views', 'turnTimings', 'turnEnds'].includes(String(property))) {
        throw new Error(`Mascot must not inspect conversation history: ${String(property)}`)
      }
      return target[property as keyof ConversationSnapshot]
    },
  })
  let current = published(snapshot)
  const listeners = new Set<() => void>()
  const callbacks: Array<() => void> = []
  const unsubscribes: Array<ReturnType<typeof vi.fn>> = []
  const face: Pick<SessionFace, 'getSnapshot' | 'subscribe'> = {
    getSnapshot: vi.fn(() => current),
    subscribe: vi.fn((callback: () => void) => {
      listeners.add(callback)
      callbacks.push(callback)
      const unsubscribe = vi.fn(() => { listeners.delete(callback) })
      unsubscribes.push(unsubscribe)
      return unsubscribe
    }),
  }
  return {
    face, listeners, callbacks, unsubscribes,
    publish(patch: Partial<ConversationSnapshot>) {
      snapshot = { ...snapshot, ...patch }
      current = published(snapshot)
      for (const listener of listeners) listener()
    },
  }
}

function nativeSessions(entries: Record<string, ReturnType<typeof nativeSession>>, initial: string | undefined) {
  let selected = initial
  const listeners = new Set<() => void>()
  const selectionCallbacks: Array<() => void> = []
  const sessions = {
    currentProvideInfo: {
      getSnapshot: () => ({ sessionId: selected }),
      subscribe: vi.fn((callback: () => void) => {
        listeners.add(callback)
        selectionCallbacks.push(callback)
        return () => { listeners.delete(callback) }
      }),
    },
    scope: (id: string) => entries[id] === undefined ? undefined : { id },
    sessionOf: (scope: { id: string }) => entries[scope.id]?.face,
  }
  return {
    // The controller consumes only the selection and read-side resolution methods.
    sessions: sessions as unknown as ISessions,
    listeners, selectionCallbacks,
    select(id: string | undefined) {
      selected = id
      for (const listener of listeners) listener()
    },
  }
}

function composer() {
  const seat = document.createElement('div')
  seat.setAttribute('data-composer-seat', '')
  const stack = document.createElement('div')
  stack.setAttribute('data-composer-stack', '')
  const dock = document.createElement('div')
  dock.setAttribute('data-queue-dock', '')
  dock.appendChild(document.createElement('span'))
  const root = document.createElement('div')
  root.setAttribute('data-composer-root', '')
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  const draft = document.createElement('textarea')
  draft.value = 'Native composer draft'
  card.appendChild(draft)
  root.appendChild(card)
  stack.append(dock, root)
  seat.appendChild(stack)
  document.body.appendChild(seat)
  return { seat, stack, dock, root, card, draft }
}

function controller(sessions?: ISessions, config = ANIMATED) {
  const value = new DeepyMascotController(document, () => sessions)
  controllers.push(value)
  value.configure(config)
  value.attach()
  return value
}

beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1536)
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    imageSmoothingEnabled: false, fillStyle: '', clearRect: vi.fn(), fillRect: vi.fn(),
    setTransform: vi.fn(), save: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
    scale: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), beginPath: vi.fn(),
    ellipse: vi.fn(), fill: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 7))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
})

afterEach(() => {
  for (const value of controllers.splice(0)) value.destroy()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  delete (document as unknown as { hidden?: boolean }).hidden
})

describe('Deepy native SessionFace state and ownership', () => {
  it.each(['text', 'reasoning'] as const)('keeps painting during frequent native %s updates', (kind) => {
    const { card } = composer()
    const source = nativeSession('a', { running: true })
    const host = nativeSessions({ a: source }, 'a')
    const ctrl = controller(host.sessions)
    const context = card.querySelector('canvas')!.getContext('2d')!
    const paint = vi.spyOn(context, 'clearRect')
    source.publish({ partial: { turn: 1, step: 1, blocks: [{ kind, text: '' }] } })
    paint.mockClear()

    for (let sample = 0; sample < 100; sample += 1) {
      source.publish({ partial: { turn: 1, step: 1, blocks: [{ kind, text: `chunk ${String(sample)}` }] } })
      vi.advanceTimersByTime(DEEPY_TICK_MS / 5)
    }

    expect(ctrl.getPose()).toBe(kind === 'reasoning' ? 'thinking' : 'streaming')
    expect(paint.mock.calls.length).toBeGreaterThanOrEqual(15)
    expect(paint.mock.calls.length).toBeLessThanOrEqual(21)
    source.publish({ running: false, partial: null })
    vi.advanceTimersByTime(DEEPY_DOZE_AFTER_MS + DEEPY_TICK_MS)
    expect(ctrl.getPose()).toBe('sleep')
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['Enter', ' '])('animates a %s reaction after idle doze and returns to sleep', (key) => {
    const { card } = composer()
    const ctrl = controller()
    const actor = getByRole(card, 'button', { name: 'Deepy' })
    const context = card.querySelector('canvas')!.getContext('2d')!
    const paint = vi.spyOn(context, 'clearRect')
    vi.advanceTimersByTime(DEEPY_DOZE_AFTER_MS + DEEPY_TICK_MS)
    expect(ctrl.getPose()).toBe('sleep')
    expect(vi.getTimerCount()).toBe(0)

    actor.focus()
    actor.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    expect(ctrl.getPose()).toBe('whaleSpout')
    paint.mockClear()
    vi.advanceTimersByTime(1000)
    expect(paint.mock.calls.length).toBeGreaterThan(2)
    vi.advanceTimersByTime(600)
    expect(ctrl.getPose()).toBe('stand')
    vi.advanceTimersByTime(DEEPY_DOZE_AFTER_MS)
    expect(ctrl.getPose()).toBe('sleep')
    expect(vi.getTimerCount()).toBe(0)
    ctrl.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['pointercancel', 'lostpointercapture'])('ends an interrupted %s gesture without a reaction or throw', (eventType) => {
    const { card } = composer()
    const source = nativeSession('a', { running: true })
    const host = nativeSessions({ a: source }, 'a')
    const ctrl = controller(host.sessions)
    const actor = getByRole(card, 'button', { name: 'Deepy' })
    const restingTransform = actor.style.transform
    const pointer = (type: string, x = 100) => {
      const event = new MouseEvent(type, { button: 0, clientX: x, clientY: 40 })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      actor.dispatchEvent(event)
    }
    pointer('pointerdown')
    pointer(eventType)
    expect(ctrl.getPose()).toBe('streaming')
    vi.advanceTimersByTime(500)
    expect(ctrl.getPose()).toBe('streaming')
    pointer('pointerup')
    expect(ctrl.getPose()).toBe('streaming')

    pointer('pointerdown')
    pointer('pointermove', 150)
    expect(actor.style.transform).not.toBe(restingTransform)
    pointer(eventType, 150)
    expect(actor.style.transform).toBe(restingTransform)
    expect(ctrl.getPose()).toBe('streaming')
    pointer('pointerup', 150)
    expect(requestAnimationFrame).not.toHaveBeenCalled()
  })

  it('ignores other pointers during a captured gesture and keeps normal release feedback', () => {
    const { card } = composer()
    const ctrl = controller()
    const actor = getByRole(card, 'button', { name: 'Deepy' })
    const pointer = (type: string, id: number) => {
      const event = new MouseEvent(type, { button: 0, clientX: 100, clientY: 40 })
      Object.defineProperty(event, 'pointerId', { value: id })
      actor.dispatchEvent(event)
    }
    pointer('pointerdown', 1)
    pointer('pointerdown', 2)
    pointer('pointercancel', 2)
    pointer('lostpointercapture', 2)
    vi.advanceTimersByTime(360)
    expect(ctrl.getPose()).toBe('pet')
    pointer('pointerup', 1)
    pointer('lostpointercapture', 1)
    expect(ctrl.getPose()).toBe('pet')
    vi.advanceTimersByTime(1900)
    expect(ctrl.getPose()).toBe('stand')
    pointer('pointerdown', 1)
    pointer('pointerup', 1)
    pointer('lostpointercapture', 1)
    expect(ctrl.getPose()).toBe('whaleSpout')
  })

  it('retires earlier reaction timers when a new drag takes control', () => {
    const { card } = composer()
    const ctrl = controller()
    const actor = getByRole(card, 'button', { name: 'Deepy' })
    ctrl.triggerReaction('pet', 300)
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 100, clientY: 40 }))
    vi.advanceTimersByTime(20)
    actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, clientY: 20 }))
    expect(ctrl.getPose()).toBe('turnR')
    vi.advanceTimersByTime(400)
    expect(ctrl.getPose()).toBe('turnR')
    actor.dispatchEvent(new MouseEvent('pointercancel'))
    expect(ctrl.getPose()).toBe('stand')
  })

  it('updates from live native fields, ignores unrelated DOM state, and never reads conversation history', () => {
    composer()
    const source = nativeSession('a')
    const host = nativeSessions({ a: source }, 'a')
    const queries = vi.spyOn(document, 'querySelector')
    const ctrl = controller(host.sessions)
    const staleUi = document.createElement('div')
    staleUi.innerHTML = '<div data-state="error"></div><div data-variant="think" data-state="running"></div><button data-composer-submit data-composer-stop></button><div role="menu"></div>'
    document.body.appendChild(staleUi)
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('stand')
    expect(queries.mock.calls.some(([query]) => /data-state|role="menu"|data-composer-stop/.test(query))).toBe(false)

    source.publish({ running: true })
    expect(ctrl.getPose()).toBe('streaming')
    source.publish({ partial: { turn: 1, step: 1, blocks: [{ kind: 'reasoning', text: 'Reasoning' }] } })
    expect(ctrl.getPose()).toBe('thinking')
    source.publish({ partial: { turn: 1, step: 1, blocks: [
      { kind: 'reasoning', text: 'Earlier reasoning' }, { kind: 'text', text: 'Current answer' },
    ] } })
    expect(ctrl.getPose()).toBe('streaming')
    source.publish({ partial: { turn: 1, step: 1, blocks: [{ kind: 'tool-call', callId: 'c', name: 'shell', argsRaw: '{}' }] } })
    expect(ctrl.getPose()).toBe('thinking')
    const call: ConversationSnapshot['runningCalls'][number] = {
      callId: 'c', name: 'shell', argsRaw: '{}', turn: 1, step: 1, time: 0, callView: null, subCalls: [],
    }
    source.publish({ partial: null, runningCalls: [call] })
    expect(ctrl.getPose()).toBe('thinking')
    source.publish({ partial: { turn: 1, step: 1, blocks: [{ kind: 'text', text: 'Parallel answer' }] } })
    expect(ctrl.getPose()).toBe('streaming')
    source.publish({ running: false })
    expect(ctrl.getPose()).toBe('stand')

    const question = new PendingWait('question', 'r' as never, 'a' as never, { questions: [{ id: 'q', question: 'Continue?' }] }, vi.fn())
    source.publish({ pending: [question] })
    expect(ctrl.getPose()).toBe('peek')
    expect(document.querySelector('[data-habitat-mode="hourglass"]')).not.toBeNull()
    source.publish({ lastAgentError: 'Agent failed' })
    expect(ctrl.getPose()).toBe('error')
    source.publish({ lastAgentError: null, pending: [], promptError: { op: 'send', error: { code: 'internal', message: 'Prompt failed', details: {} } } })
    expect(ctrl.getPose()).toBe('error')
    source.publish({ promptError: null, openError: { code: 'internal', message: 'Open failed', details: {} } })
    expect(ctrl.getPose()).toBe('error')
    source.publish({ openError: null, partial: null, runningCalls: [] })
    expect(ctrl.getPose()).toBe('stand')
    ctrl.triggerReaction('pet')
    expect(ctrl.getPose()).toBe('pet')
    source.publish({ lastAgentError: 'Live failure during interaction' })
    expect(ctrl.getPose()).toBe('error')
  })

  it('rebinds selection and replacement faces once and releases active subscriptions on disable and destroy', () => {
    composer()
    const first = nativeSession('a', { running: true })
    const second = nativeSession('b')
    const entries = { a: first, b: second }
    const host = nativeSessions(entries, 'a')
    const ctrl = controller(host.sessions)
    ctrl.attach()
    expect(host.listeners.size).toBe(1)
    expect(first.listeners.size).toBe(1)
    expect(ctrl.getPose()).toBe('streaming')
    host.select('b')
    expect(first.listeners.size).toBe(0)
    expect(first.unsubscribes[0]).toHaveBeenCalledOnce()
    expect(second.listeners.size).toBe(1)
    expect(ctrl.getPose()).toBe('stand')
    first.publish({ lastAgentError: 'Inactive session error' })
    first.callbacks[0]?.()
    expect(ctrl.getPose()).toBe('stand')
    host.select('b')
    expect(second.face.subscribe).toHaveBeenCalledOnce()

    const replacement = nativeSession('b', { lastAgentError: 'Replacement face error' })
    entries.b = replacement
    host.select('b')
    expect(second.listeners.size).toBe(0)
    expect(replacement.listeners.size).toBe(1)
    expect(ctrl.getPose()).toBe('error')
    ctrl.configure({ ...ANIMATED, mascot: 'off' })
    expect(replacement.listeners.size).toBe(0)
    expect(document.querySelector('[data-mascot-stage]')).toBeNull()
    replacement.callbacks[0]?.()
    expect(document.querySelector('[data-mascot-stage]')).toBeNull()
    ctrl.configure(ANIMATED)
    expect(replacement.listeners.size).toBe(1)
    ctrl.configure({ ...ANIMATED, enabled: false })
    expect(replacement.listeners.size).toBe(0)
    ctrl.configure(ANIMATED)
    expect(replacement.listeners.size).toBe(1)
    ctrl.destroy()
    expect(replacement.listeners.size).toBe(0)
    expect(host.listeners.size).toBe(0)
    host.selectionCallbacks[0]?.()
    replacement.callbacks.at(-1)?.()
    ctrl.attach()
    expect(replacement.listeners.size).toBe(0)
    expect(document.querySelector('[data-mascot-stage]')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the native composer and clearance structure while remounting and rebinding a returning card', () => {
    const native = composer()
    const source = nativeSession('a')
    const host = nativeSessions({ a: source }, 'a')
    const ctrl = controller(host.sessions)
    expect(native.card.parentElement).toBe(native.root)
    expect(native.root.parentElement).toBe(native.stack)
    expect(native.draft.value).toBe('Native composer draft')
    expect(native.dock.getAttribute('data-ag-cs-mascot-clearance')).toBe('1')
    expect(native.dock.style.cssText).toBe('')
    expect(native.card.style.cssText).toBe('')
    expect(native.stack.style.cssText).toBe('')
    native.card.remove()
    ctrl.syncStageState()
    expect(source.listeners.size).toBe(0)
    expect(native.dock.hasAttribute('data-ag-cs-mascot-clearance')).toBe(false)
    native.root.appendChild(native.card)
    ctrl.syncStageState()
    expect(source.listeners.size).toBe(1)
    expect(native.draft.value).toBe('Native composer draft')
    expect(getByRole(native.card, 'button', { name: 'Deepy' }).tabIndex).toBe(0)
    const expanded = document.createElement('button')
    expanded.setAttribute('aria-expanded', 'true')
    native.card.appendChild(expanded)
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('peek')
    expanded.remove()
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('stand')
  })

  it('uses DOM fallback only while no active native face can be resolved', () => {
    const native = composer()
    const source = nativeSession('a')
    const host = nativeSessions({ a: source }, undefined)
    const ctrl = controller(host.sessions)
    const fallback = document.createElement('div')
    fallback.setAttribute('data-state', 'error')
    document.body.appendChild(fallback)
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('error')
    fallback.setAttribute('data-state', 'running')
    fallback.setAttribute('data-variant', 'think')
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('thinking')
    fallback.removeAttribute('data-variant')
    fallback.removeAttribute('data-state')
    const stop = document.createElement('button')
    stop.setAttribute('data-composer-submit', '')
    stop.setAttribute('data-composer-stop', '')
    native.card.appendChild(stop)
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('streaming')
    fallback.setAttribute('role', 'menu')
    ctrl.syncStageState()
    expect(ctrl.getPose()).toBe('peek')
    host.select('a')
    expect(ctrl.getPose()).toBe('stand')
    expect(source.listeners.size).toBe(1)
    host.select('unresolved')
    expect(source.listeners.size).toBe(0)
    expect(ctrl.getPose()).toBe('peek')
    host.select('a')
    expect(ctrl.getPose()).toBe('stand')
  })

  it.each([
    { motionLevel: 'off' as const, osReducedMotion: false },
    { motionLevel: 'off' as const, osReducedMotion: true },
    { motionLevel: 'ultra' as const, osReducedMotion: true },
  ])('keeps a static discoverable whale without animation frames under $motionLevel / OS $osReducedMotion', async (motion) => {
    const native = composer()
    const source = nativeSession('a', { running: true })
    const host = nativeSessions({ a: source }, 'a')
    const ctrl = controller(host.sessions, { ...ANIMATED, ...motion })
    await Promise.resolve()
    const actor = getByRole(native.card, 'button', { name: 'Deepy' })
    const canvas = native.card.querySelector('canvas')!
    expect(actor.closest('[aria-hidden="true"]')).toBeNull()
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(canvas.width).toBe(DEEPY_CANVAS_W)
    expect(canvas.height).toBe(DEEPY_CANVAS_H)
    expect(ctrl.isSleeping()).toBe(false)
    expect(ctrl.getPose()).toBe('streaming')
    expect(vi.getTimerCount()).toBe(0)
    const context = canvas.getContext('2d')!
    const clearRect = vi.spyOn(context, 'clearRect')
    clearRect.mockClear()
    vi.advanceTimersByTime(60_000)
    expect(clearRect).not.toHaveBeenCalled()
    expect(requestAnimationFrame).not.toHaveBeenCalled()
    source.publish({ partial: { turn: 1, step: 1, blocks: [{ kind: 'reasoning', text: 'Reasoning' }] } })
    expect(ctrl.getPose()).toBe('thinking')
    expect(clearRect).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)

    actor.focus()
    actor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(ctrl.getPose()).toBe('whaleSpout')
    clearRect.mockClear()
    vi.advanceTimersByTime(DEEPY_TICK_MS * 2)
    expect(clearRect).not.toHaveBeenCalled()
    expect(requestAnimationFrame).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1600)
    expect(ctrl.getPose()).toBe('thinking')
    expect(vi.getTimerCount()).toBe(0)
    const transform = actor.style.transform
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 20, clientY: 20 }))
    actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, clientY: 10 }))
    actor.dispatchEvent(new MouseEvent('pointerup', { clientX: 150, clientY: 10 }))
    expect(actor.style.transform).toBe(transform)
    expect(requestAnimationFrame).not.toHaveBeenCalled()
    ctrl.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels in-flight throws and reaction timers when switching to static motion or hiding the window', async () => {
    const native = composer()
    const source = nativeSession('a')
    const host = nativeSessions({ a: source }, 'a')
    const ctrl = controller(host.sessions)
    const actor = getByRole(native.card, 'button', { name: 'Deepy' })
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 20, clientY: 20 }))
    actor.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, clientY: 10 }))
    actor.dispatchEvent(new MouseEvent('pointerup', { clientX: 150, clientY: 10 }))
    expect(requestAnimationFrame).toHaveBeenCalledOnce()
    ctrl.configure({ ...ANIMATED, motionLevel: 'off' })
    await Promise.resolve()
    expect(cancelAnimationFrame).toHaveBeenCalledWith(7)
    expect(ctrl.getPose()).toBe('stand')
    expect(actor.style.transform).toBe('translate3d(0px, 0px, 0) rotate(0.000rad)')
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(10_000)
    expect(requestAnimationFrame).toHaveBeenCalledOnce()

    ctrl.configure(ANIMATED)
    ctrl.triggerReaction('pet')
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    ctrl.syncStageState()
    expect(ctrl.isSleeping()).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    const canvas = native.card.querySelector('canvas')!
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)
    source.publish({ lastAgentError: 'Failure received while hidden' })
    expect(canvas.width).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    ctrl.triggerReaction('pet')
    actor.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 20, clientY: 20 }))
    expect(vi.getTimerCount()).toBe(0)
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    ctrl.syncStageState()
    expect(ctrl.isSleeping()).toBe(false)
    expect(ctrl.getPose()).toBe('error')
    expect(canvas.width).toBe(DEEPY_CANVAS_W)
    expect(canvas.height).toBe(DEEPY_CANVAS_H)
    ctrl.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })
})
