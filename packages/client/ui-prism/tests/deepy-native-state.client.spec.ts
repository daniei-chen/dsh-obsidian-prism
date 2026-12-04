// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getByRole } from '@testing-library/dom'
import { PendingWait, type ConversationSnapshot, type ISessions, type SessionFace, type SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { conversationSnapshot } from '@deepseek-ai/dsh-client-test-runtime'
import { DeepyMascotController, type DeepyMascotConfig } from '../src/client/runtime/deepy-mascot.ts'
import type { UpstreamDualMascotStage } from '../src/client/runtime/upstream-dual-mascot-rig.js'

const controllers: DeepyMascotController[] = []
const ANIMATED: DeepyMascotConfig = { enabled: true, mascot: 'whale', habitat: 'auto', motionLevel: 'ultra', osReducedMotion: false }
const STATIC: DeepyMascotConfig = { ...ANIMATED, motionLevel: 'off', osReducedMotion: true }

function createContext() {
  return {
    imageSmoothingEnabled: false,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    clearRect: vi.fn(), fillRect: vi.fn(), setTransform: vi.fn(), save: vi.fn(),
    translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), restore: vi.fn(),
    drawImage: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), fill: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D
}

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
  const face: Pick<SessionFace, 'getSnapshot' | 'subscribe'> = {
    getSnapshot: vi.fn(() => current),
    subscribe: vi.fn((callback: () => void) => {
      listeners.add(callback)
      return () => { listeners.delete(callback) }
    }),
  }
  return {
    face, listeners,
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
  const sessions = {
    currentProvideInfo: {
      getSnapshot: () => ({ sessionId: selected }),
      subscribe: vi.fn((callback: () => void) => {
        listeners.add(callback)
        return () => { listeners.delete(callback) }
      }),
    },
    scope: (id: string) => entries[id] === undefined ? undefined : { id },
    sessionOf: (scope: { id: string }) => entries[scope.id]?.face,
  }
  return {
    sessions: sessions as unknown as ISessions,
    listeners,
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
  const root = document.createElement('div')
  root.setAttribute('data-composer-root', '')
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  const draft = document.createElement('textarea')
  draft.value = 'Native composer draft'
  card.append(draft)
  root.append(card)
  stack.append(dock, root)
  seat.append(stack)
  document.body.append(seat)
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
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(128)
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(createContext())
})

afterEach(() => {
  for (const value of controllers.splice(0)) value.destroy()
  vi.restoreAllMocks()
  vi.useRealTimers()
  delete (document as unknown as { hidden?: boolean }).hidden
})

describe('Deepy native SessionFace state and ownership', () => {
  it('forwards completed-run activity to the mounted actors without rebuilding the stage', () => {
    const { card } = composer()
    const ctrl = controller(undefined, { ...STATIC, mascot: 'quad-minis' })
    const rig = (ctrl as unknown as { upstreamRig: UpstreamDualMascotStage }).upstreamRig
    const notify = vi.spyOn(rig, 'notify')
    const stage = card.querySelector('[data-mascot-stage]')
    ctrl.notify('complete', { durationMs: 1200 })
    expect(notify).toHaveBeenCalledWith('complete', { durationMs: 1200 })
    expect(card.querySelector('[data-mascot-stage]')).toBe(stage)
  })

  it('does not emit owned aria-hidden mutations during repeated steady-state synchronization', () => {
    const { card } = composer()
    const ctrl = controller(undefined, { ...STATIC, mascot: 'quad-minis' })
    const observer = new MutationObserver(() => {})
    observer.observe(card, { attributes: true, subtree: true, attributeFilter: ['aria-hidden'] })
    for (let index = 0; index < 10; index++) ctrl.syncStageState()
    expect(observer.takeRecords()).toEqual([])
    observer.disconnect()
  })

  it('preserves a user-built tower, positions and poke state across replacement cards and a route gap', () => {
    const first = composer()
    const ctrl = controller(undefined, { ...STATIC, mascot: 'quad-minis' })
    const rig = (ctrl as unknown as { upstreamRig: UpstreamDualMascotStage }).upstreamRig
    expect(rig.stackOnto('whale', 'clawd')).toBe(true)
    expect(rig.stackOnto('cat', 'whale')).toBe(true)
    rig.poke('dragon')
    const stage = first.card.querySelector('[data-mascot-stage]')
    const actors = [...first.card.querySelectorAll('[data-mascot-id]')]
    const before = rig.getLayoutSnapshot()
    first.seat.remove()
    ctrl.syncStageState()
    expect(ctrl.isSleeping()).toBe(true)
    const next = composer()
    ctrl.syncStageState()
    expect(next.card.querySelector('[data-mascot-stage]')).toBe(stage)
    expect([...next.card.querySelectorAll('[data-mascot-id]')]).toEqual(actors)
    expect((ctrl as unknown as { upstreamRig: UpstreamDualMascotStage }).upstreamRig).toBe(rig)
    const after = rig.getLayoutSnapshot()
    expect(after.towers).toEqual(before.towers)
    expect(after.actors?.map(({ id, stackedOn, pokeCount }) => ({ id, stackedOn, pokeCount })))
      .toEqual(before.actors?.map(({ id, stackedOn, pokeCount }) => ({ id, stackedOn, pokeCount })))
    expect(ctrl.isSleeping()).toBe(false)
  })

  it('retains all four companions and mini crabs through sending, completion, pending input, and session changes', () => {
    const { card } = composer()
    const first = nativeSession('a')
    const second = nativeSession('b')
    const host = nativeSessions({ a: first, b: second }, 'a')
    controller(host.sessions, { ...STATIC, mascot: 'quad-minis' })
    const actors = [...card.querySelectorAll('[data-mascot-id]')]
    const assertRoster = () => {
      expect([...card.querySelectorAll('[data-mascot-id]')]).toEqual(actors)
      expect(actors).toHaveLength(4)
      expect(card.querySelectorAll('.ag-v2-mini-crab-canvas')).toHaveLength(3)
    }
    assertRoster()
    first.publish({ running: true })
    assertRoster()
    first.publish({ running: false, partial: null })
    assertRoster()
    const question = new PendingWait('question', 'request' as never, 'a' as never,
      { questions: [{ id: 'q', question: 'Continue?' }] }, vi.fn())
    first.publish({ pending: [question] })
    assertRoster()
    first.publish({ pending: [] })
    host.select('b')
    assertRoster()
    second.publish({ running: true })
    assertRoster()
    second.publish({ running: false })
    assertRoster()
    expect(first.listeners.size).toBe(0)
    expect(second.listeners.size).toBe(1)
  })

  it('follows native running, reasoning, completion, and error fields without reading conversation history', () => {
    const { card } = composer()
    const source = nativeSession('a')
    const host = nativeSessions({ a: source }, 'a')
    const ctrl = controller(host.sessions)

    source.publish({ running: true, partial: { turn: 1, step: 1, blocks: [{ kind: 'text', text: 'answer' }] } })
    expect(ctrl.getPose()).toBe('streaming')
    source.publish({ partial: { turn: 1, step: 1, blocks: [{ kind: 'reasoning', text: 'reasoning' }] } })
    expect(ctrl.getPose()).toBe('thinking')
    source.publish({ partial: { turn: 1, step: 1, blocks: [
      { kind: 'reasoning', text: 'earlier' }, { kind: 'text', text: 'answer' },
    ] } })
    expect(ctrl.getPose()).toBe('streaming')
    source.publish({ running: false, partial: null })
    expect(['stand', 'sleep']).toContain(ctrl.getPose())
    source.publish({ lastAgentError: 'Agent failed' })
    expect(ctrl.getPose()).toBe('error')
    source.publish({ lastAgentError: null })
    expect(card.querySelector('.ag-v2-mascot-actor')).not.toBeNull()
  })

  it('makes a native pending interaction yield the stage, then restores accessible keyboard activation', () => {
    const { card } = composer()
    const source = nativeSession('a')
    const host = nativeSessions({ a: source }, 'a')
    const ctrl = controller(host.sessions)
    const stage = card.querySelector<HTMLElement>('[data-mascot-stage]')!
    const actor = stage.querySelector<HTMLElement>('[data-mascot-id="whale"]')!

    const question = new PendingWait('question', 'request' as never, 'a' as never,
      { questions: [{ id: 'q', question: 'Continue?' }] }, vi.fn())
    source.publish({ pending: [question] })
    expect(ctrl.getPose()).toBe('peek')
    expect(stage.getAttribute('data-ag-mascot-peek')).toBe('1')
    expect(actor.tabIndex).toBe(-1)

    source.publish({ pending: [] })
    expect(stage.hasAttribute('data-ag-mascot-peek')).toBe(false)
    expect(actor.tabIndex).toBe(0)
    expect(getByRole(card, 'button', { name: 'DeepSeek Whale' })).toBe(actor)
    actor.focus()
    actor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(ctrl.getPose()).toMatch(/^(?:happy|whaleSpout)$/u)
  })

  it('rebinds the active session and disposes its subscriptions with the resident stage', () => {
    const native = composer()
    const first = nativeSession('a', { running: true })
    const second = nativeSession('b')
    const entries = { a: first, b: second }
    const host = nativeSessions(entries, 'a')
    const ctrl = controller(host.sessions)
    expect(first.listeners.size).toBe(1)
    expect(ctrl.getPose()).toBe('streaming')

    host.select('b')
    expect(first.listeners.size).toBe(0)
    expect(second.listeners.size).toBe(1)
    expect(['stand', 'sleep']).toContain(ctrl.getPose())
    ctrl.configure({ ...ANIMATED, mascot: 'off' })
    expect(second.listeners.size).toBe(0)
    expect(native.card.querySelector('[data-mascot-stage]')).toBeNull()

    ctrl.configure(ANIMATED)
    expect(second.listeners.size).toBe(1)
    ctrl.destroy()
    expect(second.listeners.size).toBe(0)
    expect(host.listeners.size).toBe(0)
  })

  it('keeps the native draft in place and parks/resumes the upstream canvas on visibility changes', () => {
    const native = composer()
    const ctrl = controller(undefined, STATIC)
    const actor = native.card.querySelector<HTMLElement>('[data-mascot-id="whale"]')!
    const canvas = actor.querySelector('canvas')!
    expect(native.draft.value).toBe('Native composer draft')
    expect([canvas.width, canvas.height]).toEqual([96, 84])
    expect(vi.getTimerCount()).toBe(0)

    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    ctrl.syncStageState()
    expect(ctrl.isSleeping()).toBe(true)
    expect([canvas.width, canvas.height]).toEqual([0, 0])
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    ctrl.syncStageState()
    expect(ctrl.isSleeping()).toBe(false)
    expect([canvas.width, canvas.height]).toEqual([96, 84])
    expect(native.draft.value).toBe('Native composer draft')
    expect(vi.getTimerCount()).toBe(0)
  })
})
