// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeepyMascotController, type DeepyMascotConfig } from '../src/theme/client/runtime/deepy-mascot.ts'
import { SeasonalSnowController } from '../src/theme/client/runtime/seasonal-snow.ts'
import { mountDualMascotStage, type UpstreamDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import {
  MOTION_OCCLUDED_ATTRIBUTE, MOTION_OCCLUSION_THRESHOLD, MOTION_VISIBILITY_EVENT,
} from '../src/theme/shared/window-visibility.ts'

const cleanup: Array<() => void> = []
let clock = 1000
let hidden = false

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 4, 12))
  clock = 1000
  hidden = false
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 760, height: 100, left: 0, top: 500, right: 760, bottom: 600, x: 0, y: 500, toJSON() {},
  } as DOMRect)
  localStorage.clear()
  document.body.replaceChildren()
  document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
})

afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function advance(ms: number): void {
  clock += ms
  vi.advanceTimersByTime(ms)
}

interface Composer {
  main: HTMLElement
  card: HTMLElement
  editor: HTMLTextAreaElement | HTMLDivElement
}

function composer(session: string, kind: 'textarea' | 'editable' = 'textarea'): Composer {
  const main = document.createElement('main')
  main.setAttribute('data-conversation-content', '')
  main.setAttribute('data-conversation-session', session)
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  let editor: HTMLTextAreaElement | HTMLDivElement
  if (kind === 'textarea') editor = document.createElement('textarea')
  else {
    const editable = document.createElement('div')
    editable.setAttribute('data-composer-input', '')
    editable.setAttribute('contenteditable', 'true')
    editor = editable
  }
  card.append(editor)
  main.append(card)
  document.body.append(main)
  return { main, card, editor }
}

function typeInput(editor: HTMLTextAreaElement | HTMLDivElement, value: string, caret: number,
  data?: string, inputType = 'insertText'): void {
  if (editor instanceof HTMLTextAreaElement) {
    editor.value = value
    editor.setSelectionRange(caret, caret)
  } else editor.textContent = value
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data: data ?? null }))
}

function caretInput(editor: HTMLTextAreaElement, value: string, caret: number): void {
  editor.value = value
  editor.setSelectionRange(caret, caret)
  editor.dispatchEvent(new Event('input', { bubbles: true }))
}

function liveController(route = 'a', overrides: Partial<DeepyMascotConfig> = {}) {
  let activeRoute = route
  const controller = new DeepyMascotController(document, undefined, undefined, () => activeRoute)
  cleanup.push(() => controller.destroy())
  const config: DeepyMascotConfig = {
    enabled: true, mascot: 'quad-minis', habitat: 'off', motionLevel: 'off', osReducedMotion: true, ...overrides,
  }
  controller.configure(config)
  controller.attach()
  const rig = (controller as unknown as { upstreamRig: UpstreamDualMascotStage | null }).upstreamRig
  if (rig === null) throw new Error('Expected a mounted mascot rig')
  const typeSpy = vi.spyOn(rig, 'onUserType')
  return {
    controller, rig, config, typeSpy,
    setRoute(next: string) { activeRoute = next; controller.syncStageState() },
  }
}

describe('composer typing bridge', () => {
  it('delivers the first ordinary tail immediately, coalesces rapid input, and never drops the latest tail', () => {
    const { editor } = composer('a')
    const { typeSpy } = liveController()
    const textarea = editor as HTMLTextAreaElement

    typeInput(textarea, 'a', 1, 'a')
    expect(typeSpy.mock.calls).toEqual([['a']])

    advance(10)
    typeInput(textarea, 'ab', 2, 'b')
    advance(10)
    typeInput(textarea, 'abc', 3, 'c')
    advance(39)
    expect(typeSpy.mock.calls).toEqual([['a']])
    advance(1)
    expect(typeSpy.mock.calls).toEqual([['a'], ['c']])

    advance(60)
    caretInput(textarea, 'abcd', 4)
    expect(typeSpy.mock.calls).toEqual([['a'], ['c'], ['abcd']])

    advance(10)
    caretInput(textarea, 'abcde', 5)
    advance(10)
    caretInput(textarea, 'abcdef', 6)
    advance(39)
    expect(typeSpy).toHaveBeenCalledTimes(3)
    advance(1)
    expect(typeSpy).toHaveBeenCalledTimes(4)
    expect(typeSpy).toHaveBeenLastCalledWith('cdef')
    expect(typeSpy.mock.calls.flat()).not.toContain('abcde')
  })

  it('reads the inserted punctuation from event data or the caret-local text in the middle of a draft', () => {
    const { editor } = composer('a')
    const { typeSpy } = liveController()
    const textarea = editor as HTMLTextAreaElement

    typeInput(textarea, 'world', 5, 'd')
    advance(10)
    typeInput(textarea, 'wo?rld', 3, '?')
    expect(typeSpy.mock.calls).toEqual([['d'], ['?']])

    advance(10)
    caretInput(textarea, 'hey!you', 4)
    expect(typeSpy.mock.calls).toEqual([['d'], ['?'], ['hey!']])
  })

  it('uses selection text before the caret for contenteditable drafts', () => {
    const { editor } = composer('a', 'editable')
    const editable = editor as HTMLDivElement
    const text = document.createTextNode('tailword')
    editable.append(text)
    const controller = new DeepyMascotController(document)
    cleanup.push(() => controller.destroy())
    controller.configure({ enabled: true, mascot: 'quad-minis', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
    controller.attach()
    const rig = (controller as unknown as { upstreamRig: UpstreamDualMascotStage }).upstreamRig
    const typeSpy = vi.spyOn(rig, 'onUserType')
    const selection = document.getSelection()
    expect(selection).not.toBeNull()

    text.data = 'tail?word'
    const range = document.createRange()
    range.setStart(text, 5)
    range.collapse(true)
    selection!.removeAllRanges()
    selection!.addRange(range)
    editable.dispatchEvent(new Event('input', { bubbles: true }))
    expect(typeSpy.mock.calls).toEqual([['ail?']])
  })

  it('replaces a pending tail with the new word instead of replaying the previous one', () => {
    const { editor } = composer('a')
    const { typeSpy } = liveController()
    const textarea = editor as HTMLTextAreaElement

    typeInput(textarea, 'a', 1, 'a')
    advance(10)
    caretInput(textarea, 'abc', 3)
    advance(10)
    caretInput(textarea, 'xyz', 3)
    advance(39)
    expect(typeSpy.mock.calls).toEqual([['a']])
    advance(1)
    expect(typeSpy.mock.calls).toEqual([['a'], ['xyz']])
    expect(typeSpy.mock.calls.flat()).not.toContain('abc')
  })

  it('rejects stale tail data when the focused caret is at the start of a non-empty draft', () => {
    const { editor } = composer('a')
    const { typeSpy } = liveController()
    const textarea = editor as HTMLTextAreaElement

    textarea.value = 'abc'
    textarea.focus()
    textarea.setSelectionRange(0, 0)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'c' }))
    expect(typeSpy).not.toHaveBeenCalled()

    textarea.setSelectionRange(3, 3)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'c' }))
    expect(typeSpy.mock.calls).toEqual([['c']])
  })

  it('delivers an IME commit once, admits an immediate changed edit, and rejects late duplicates or stale data', () => {
    const { editor } = composer('a')
    const { typeSpy } = liveController()
    const textarea = editor as HTMLTextAreaElement

    textarea.value = '雪'
    textarea.setSelectionRange(1, 1)
    textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    textarea.dispatchEvent(new InputEvent('input', {
      bubbles: true, inputType: 'insertCompositionText', isComposing: true, data: '雪',
    }))
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromComposition', data: '雪' }))
    expect(typeSpy).not.toHaveBeenCalled()

    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '雪' }))
    expect(typeSpy.mock.calls).toEqual([['雪']])
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '雪' }))
    expect(typeSpy).toHaveBeenCalledOnce()

    textarea.value = '雪!'
    textarea.setSelectionRange(2, 2)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '!' }))
    expect(typeSpy.mock.calls).toEqual([['雪'], ['!']])

    advance(1_000)
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '雪' }))
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '雪' }))
    expect(typeSpy.mock.calls).toEqual([['雪'], ['!']])

    textarea.value = '雪'
    textarea.setSelectionRange(1, 1)
    textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '雪' }))
    expect(typeSpy.mock.calls).toEqual([['雪'], ['!'], ['雪']])
    advance(5)
    textarea.value = '雪a'
    textarea.setSelectionRange(2, 2)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'a' }))
    advance(55)
    expect(typeSpy.mock.calls).toEqual([['雪'], ['!'], ['雪'], ['a']])
  })

  it('invalidates pending work on route or session switches and ignores inputs from an old card', () => {
    const first = composer('a'), second = composer('b')
    const { typeSpy, setRoute } = liveController('a')
    const firstEditor = first.editor as HTMLTextAreaElement
    const secondEditor = second.editor as HTMLTextAreaElement

    typeInput(firstEditor, 'a', 1, 'a')
    advance(10)
    typeInput(firstEditor, 'ab', 2, 'b')
    setRoute('b')
    advance(100)
    expect(typeSpy.mock.calls).toEqual([['a']])

    typeInput(firstEditor, 'abc', 3, 'c')
    expect(typeSpy.mock.calls).toEqual([['a']])

    typeInput(secondEditor, 'x', 1, 'x')
    expect(typeSpy.mock.calls).toEqual([['a'], ['x']])
    advance(10)
    typeInput(secondEditor, 'xy', 2, 'y')
    second.main.setAttribute('data-conversation-session', 'b2')
    setRoute('b2')
    advance(100)
    expect(typeSpy.mock.calls).toEqual([['a'], ['x']])

    typeInput(secondEditor, 'xyz', 3, 'z')
    expect(typeSpy.mock.calls).toEqual([['a'], ['x'], ['z']])
  })

  it('invalidates pending work when the active route changes over a reused fallback card', () => {
    const { editor } = composer('a')
    const { typeSpy, setRoute } = liveController('a')
    const textarea = editor as HTMLTextAreaElement

    typeInput(textarea, 'a', 1, 'a')
    advance(10)
    typeInput(textarea, 'ab', 2, 'b')
    setRoute('b')
    advance(100)
    expect(typeSpy.mock.calls).toEqual([['a']])

    typeInput(textarea, 'abc', 3, 'c')
    expect(typeSpy.mock.calls).toEqual([['a'], ['c']])
  })

  it('clears pending trailing work on destroy and configuration disable', () => {
    const first = composer('a')
    const live = liveController()
    const firstEditor = first.editor as HTMLTextAreaElement
    typeInput(firstEditor, 'a', 1, 'a')
    advance(10)
    typeInput(firstEditor, 'ab', 2, 'b')
    expect(live.typeSpy).toHaveBeenCalledOnce()
    live.controller.destroy()
    advance(100)
    expect(live.typeSpy).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(0)
    expect(vi.getTimerCount()).toBe(0)

    document.body.replaceChildren()
    const second = composer('a')
    const disabled = liveController()
    const secondEditor = second.editor as HTMLTextAreaElement
    typeInput(secondEditor, 'x', 1, 'x')
    advance(10)
    typeInput(secondEditor, 'xy', 2, 'y')
    expect(disabled.typeSpy).toHaveBeenCalledOnce()
    disabled.controller.configure({ ...disabled.config, enabled: false })
    advance(100)
    expect(disabled.typeSpy).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps typing live through ordinary blur while measured occlusion still suspends motion', () => {
    const { editor } = composer('a')
    const { controller, rig, typeSpy } = liveController('a', { motionLevel: 'ultra', osReducedMotion: false })
    const textarea = editor as HTMLTextAreaElement

    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    window.dispatchEvent(new Event('blur'))
    controller.syncStageState()
    expect(controller.isSleeping()).toBe(false)
    expect(rig.getLayoutSnapshot().perf.timerIntervalMs).toBeGreaterThan(0)

    typeInput(textarea, 'q', 1, 'q')
    advance(10)
    typeInput(textarea, 'q?', 2, '?')
    expect(typeSpy.mock.calls).toEqual([['q'], ['?']])

    expect(MOTION_OCCLUSION_THRESHOLD).toBe(0.8)
    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(rig.getLayoutSnapshot().perf.timerIntervalMs).toBe(0)
    document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(rig.getLayoutSnapshot().perf.timerIntervalMs).toBeGreaterThan(0)
  })
})

describe('rig typing render cadence', () => {
  it('suppresses redundant renders during a fast burst, resumes when it ages out, and always renders punctuation', () => {
    const frames = new Map<number, FrameRequestCallback>()
    let frameId = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      const id = ++frameId
      frames.set(id, callback)
      return id
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
    const host = document.createElement('div')
    document.body.append(host)
    const rig = mountDualMascotStage(host, {
      mascot: 'quad-minis', reducedMotion: false, pauseOnBlur: false, keyboardAccess: true,
    })!
    cleanup.push(() => rig.destroy())
    const flushFrames = (): void => {
      const pending = [...frames]
      frames.clear()
      for (const [, callback] of pending) callback(clock)
    }

    frames.clear()
    rig.onUserType('a')
    expect(frames.size).toBe(1)
    flushFrames()
    expect(frames.size).toBe(0)

    clock += 20
    rig.onUserType('b')
    expect(frames.size).toBe(0)

    clock += 850
    rig.onUserType('c')
    expect(frames.size).toBe(1)
    flushFrames()

    clock += 10
    rig.onUserType('why?')
    expect(frames.size).toBe(1)
    flushFrames()

    rig.destroy()
    frames.clear()
    rig.onUserType('after')
    expect(frames.size).toBe(0)
  })
})

describe('seasonal snow input ordering', () => {
  function liveSnow(activeSession?: () => string | undefined) {
    const controller = new SeasonalSnowController(document, undefined, activeSession)
    cleanup.push(() => controller.destroy())
    controller.configure({ enabled: true, reducedMotion: false, dark: false })
    controller.attach()
    const internals = controller as unknown as {
      shed: { trigger: (overlay: Element, shell: Element, width: number, opts?: Record<string, unknown>) => boolean }
    }
    return { controller, trigger: vi.spyOn(internals.shed, 'trigger') }
  }

  it('deduplicates an IME commit and late echoes beyond 40ms while admitting the next real edit', () => {
    const { editor } = composer('a')
    const textarea = editor as HTMLTextAreaElement
    const { trigger } = liveSnow()

    textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    textarea.value = '雪'
    textarea.setSelectionRange(1, 1)
    textarea.dispatchEvent(new InputEvent('input', {
      bubbles: true, inputType: 'insertCompositionText', isComposing: true, data: '雪',
    }))
    expect(trigger).not.toHaveBeenCalled()

    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '雪' }))
    expect(trigger).toHaveBeenCalledOnce()
    advance(1_000)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '雪' }))
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '雪' }))
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null }))
    expect(trigger).toHaveBeenCalledOnce()

    textarea.value = '雪!'
    textarea.setSelectionRange(2, 2)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '!' }))
    expect(trigger).toHaveBeenCalledTimes(2)
  })

  it('rejects stale event data before a current edit without swallowing the real event', () => {
    const { editor } = composer('a')
    const textarea = editor as HTMLTextAreaElement
    const { trigger } = liveSnow()

    textarea.value = 'ab'
    textarea.setSelectionRange(2, 2)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'b' }))
    expect(trigger).toHaveBeenCalledOnce()

    textarea.value = 'abc'
    textarea.setSelectionRange(3, 3)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'b' }))
    expect(trigger).toHaveBeenCalledOnce()

    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'c' }))
    expect(trigger).toHaveBeenCalledTimes(2)
  })

  it('rejects stale tail data at a focused caret offset zero', () => {
    const { editor } = composer('a')
    const textarea = editor as HTMLTextAreaElement
    const { trigger } = liveSnow()

    textarea.value = 'abc'
    textarea.focus()
    textarea.setSelectionRange(0, 0)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'c' }))
    expect(trigger).not.toHaveBeenCalled()

    textarea.value = 'abcd'
    textarea.setSelectionRange(4, 4)
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'd' }))
    expect(trigger).toHaveBeenCalledOnce()
  })

  it('ignores stale input and composition events from a previous route card', () => {
    const first = composer('a'), second = composer('b')
    let route = 'a'
    const { trigger } = liveSnow(() => route)
    const firstEditor = first.editor as HTMLTextAreaElement
    const secondEditor = second.editor as HTMLTextAreaElement

    firstEditor.value = 'old'
    firstEditor.setSelectionRange(3, 3)
    firstEditor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'd' }))
    expect(trigger).toHaveBeenCalledOnce()

    firstEditor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    route = 'b'
    document.dispatchEvent(new Event('visibilitychange'))
    firstEditor.value = 'old2'
    firstEditor.setSelectionRange(4, 4)
    firstEditor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '2' }))
    firstEditor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '2' }))
    expect(trigger).toHaveBeenCalledOnce()

    secondEditor.value = 'new'
    secondEditor.setSelectionRange(3, 3)
    secondEditor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'w' }))
    expect(trigger).toHaveBeenCalledTimes(2)
  })
})
