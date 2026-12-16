// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { foldHistoricalSteps, WorkbenchEnhancer } from '../src/theme/client/runtime/workbench-enhancer.ts'

const activeEnhancers: WorkbenchEnhancer[] = []
let frames = new Map<number, FrameRequestCallback>()
let nextFrameId = 1
let requestFrame = vi.fn<(callback: FrameRequestCallback) => number>()
let cancelFrame = vi.fn<(id: number) => void>()
let savedWinRequest: PropertyDescriptor | undefined
let savedWinCancel: PropertyDescriptor | undefined
let savedGlobalRequest: PropertyDescriptor | undefined
let savedGlobalCancel: PropertyDescriptor | undefined
let globalIsWindow = false

function defineProperty(target: object, key: string, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor === undefined) Reflect.deleteProperty(target, key)
  else Object.defineProperty(target, key, descriptor)
}

function installFrameQueue(): void {
  frames = new Map()
  nextFrameId = 1
  requestFrame = vi.fn((callback: FrameRequestCallback) => {
    const id = nextFrameId
    nextFrameId += 1
    frames.set(id, callback)
    return id
  })
  cancelFrame = vi.fn((id: number) => { frames.delete(id) })
  Object.defineProperty(window, 'requestAnimationFrame', {
    configurable: true, writable: true, value: requestFrame,
  })
  Object.defineProperty(window, 'cancelAnimationFrame', {
    configurable: true, writable: true, value: cancelFrame,
  })
  if (!globalIsWindow) {
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true, writable: true, value: requestFrame,
    })
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      configurable: true, writable: true, value: cancelFrame,
    })
  }
}

function disableAnimationFrames(): void {
  Object.defineProperty(window, 'requestAnimationFrame', {
    configurable: true, writable: true, value: undefined,
  })
  Object.defineProperty(window, 'cancelAnimationFrame', {
    configurable: true, writable: true, value: undefined,
  })
  if (!globalIsWindow) {
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true, writable: true, value: undefined,
    })
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      configurable: true, writable: true, value: undefined,
    })
  }
}

function flushNextFrame(): boolean {
  const next = frames.entries().next()
  if (next.done) return false
  const [id, callback] = next.value
  frames.delete(id)
  callback(16)
  return true
}

function conversation(session = 'session-a'): { content: HTMLElement; flow: HTMLElement } {
  const content = document.createElement('main')
  content.setAttribute('data-conversation-content', '')
  content.setAttribute('data-conversation-session', session)
  content.setAttribute('data-content-phase', 'active')
  const flow = document.createElement('div')
  flow.setAttribute('data-chat-flow', '')
  content.append(flow)
  document.body.append(content)
  return { content, flow }
}

function userTurn(label: string): HTMLElement {
  const turn = document.createElement('div')
  turn.setAttribute('data-chat-flow-kind', 'user')
  turn.setAttribute('data-user-message', '')
  turn.setAttribute('data-user-bubble', '')
  turn.textContent = label
  return turn
}

function processButton(): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('data-turn-process', '1')
  button.setAttribute('data-open', 'true')
  button.setAttribute('aria-expanded', 'true')
  button.textContent = '用时 5s'
  return button
}

function reasoningRow(options: { ariaExpanded?: string | null; legacyOpen?: boolean } = {}): {
  wrapper: HTMLElement
  row: HTMLElement
} {
  const wrapper = document.createElement('div')
  wrapper.setAttribute('data-variant', 'think')
  const root = document.createElement('div')
  if (options.legacyOpen !== false) root.setAttribute('data-open', 'true')
  const header = document.createElement('div')
  header.setAttribute('data-disclosure-header', 'true')
  const row = document.createElement('div')
  row.setAttribute('data-disclosure-row', 'true')
  row.setAttribute('data-expandable', 'true')
  row.setAttribute('role', 'button')
  row.tabIndex = 0
  if (options.ariaExpanded !== null) {
    row.setAttribute('aria-expanded', options.ariaExpanded ?? 'true')
  }
  header.append(row)
  root.append(header)
  wrapper.append(root)
  return { wrapper, row }
}

function recordedClicks(flow: HTMLElement): HTMLElement[] {
  const clicks: HTMLElement[] = []
  flow.addEventListener('click', event => {
    const target = event.target as HTMLElement
    clicks.push(target)
    const disclosure = target.closest<HTMLElement>('[data-disclosure-row], [data-turn-process]')
    if (disclosure !== null) {
      disclosure.setAttribute('aria-expanded', 'false')
      disclosure.setAttribute('data-open', 'false')
    }
  })
  return clicks
}

function makeEnhancer(attach = true): WorkbenchEnhancer {
  const enhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
  activeEnhancers.push(enhancer)
  if (attach) enhancer.attach()
  return enhancer
}

function captureOf(options: boolean | AddEventListenerOptions | EventListenerOptions | undefined): boolean {
  return typeof options === 'boolean' ? options : options?.capture === true
}

beforeEach(() => {
  globalIsWindow = (globalThis as unknown) === (window as unknown)
  savedWinRequest = Object.getOwnPropertyDescriptor(window, 'requestAnimationFrame')
  savedWinCancel = Object.getOwnPropertyDescriptor(window, 'cancelAnimationFrame')
  savedGlobalRequest = globalIsWindow ? undefined : Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame')
  savedGlobalCancel = globalIsWindow ? undefined : Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame')
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-prism-native')
  document.documentElement.removeAttribute('data-ag-cs-win-blur')
  document.documentElement.removeAttribute('data-ag-cs-active-turn')
  installFrameQueue()
})

afterEach(() => {
  for (const enhancer of activeEnhancers.splice(0).reverse()) enhancer.destroy()
  frames.clear()
  defineProperty(window, 'requestAnimationFrame', savedWinRequest)
  defineProperty(window, 'cancelAnimationFrame', savedWinCancel)
  if (!globalIsWindow) {
    defineProperty(globalThis, 'requestAnimationFrame', savedGlobalRequest)
    defineProperty(globalThis, 'cancelAnimationFrame', savedGlobalCancel)
  }
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('Harness historical step-fold scheduler', () => {
  it('folds open aria-expanded reasoning/process rows while preserving the latest turn and exclusions', () => {
    const { flow } = conversation()
    const clicks = recordedClicks(flow)
    const legacy = reasoningRow({ ariaExpanded: null })
    const oldProcess = processButton()
    const oldReasoning = reasoningRow()
    flow.append(userTurn('first'), legacy.wrapper, oldProcess, oldReasoning.wrapper)

    const staleClosed = reasoningRow({ ariaExpanded: 'false' })
    const hidden = reasoningRow(); hidden.wrapper.hidden = true
    const inert = reasoningRow(); inert.wrapper.setAttribute('inert', '')
    const ariaHidden = reasoningRow(); ariaHidden.wrapper.setAttribute('aria-hidden', 'true')
    const turnProcessHidden = reasoningRow()
    const turnProcessHiddenHost = document.createElement('div')
    turnProcessHiddenHost.setAttribute('data-turn-process-hidden', 'true')
    turnProcessHiddenHost.append(turnProcessHidden.wrapper)
    const inactive = reasoningRow()
    const inactiveHost = document.createElement('div')
    inactiveHost.setAttribute('data-content-phase', 'inactive')
    inactiveHost.append(inactive.wrapper)
    const editor = reasoningRow()
    const editorHost = document.createElement('div')
    editorHost.setAttribute('contenteditable', 'true')
    editorHost.append(editor.wrapper)
    const closedProcess = processButton()
    closedProcess.setAttribute('aria-expanded', 'false')
    const nonThink = document.createElement('div')
    nonThink.setAttribute('data-disclosure-row', 'true')
    nonThink.setAttribute('aria-expanded', 'true')
    const generic = document.createElement('button')
    generic.setAttribute('aria-expanded', 'true')
    flow.append(staleClosed.wrapper, hidden.wrapper, inert.wrapper, ariaHidden.wrapper,
      turnProcessHiddenHost, inactiveHost, editorHost, closedProcess, nonThink, generic)

    flow.append(userTurn('latest'))
    const latestProcess = processButton()
    const latestReasoning = reasoningRow()
    flow.append(latestProcess, latestReasoning.wrapper)

    const enhancer = makeEnhancer()
    const trigger = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')
    expect(trigger).not.toBeNull()
    trigger?.click()
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-fold')?.click()

    expect(clicks).toEqual([legacy.row, oldProcess, oldReasoning.row])
    expect(requestFrame).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
    expect(enhancer.foldHistoricalSteps(flow)).toBe(0)
    expect(latestProcess.hasAttribute('data-ag-cs-sonar')).toBe(false)
    expect(latestReasoning.row.getAttribute('aria-expanded')).toBe('true')
  })

  it('clicks two targets per frame above four and stays synchronous at four or without rAF', () => {
    const { flow } = conversation()
    const clicks = recordedClicks(flow)
    const rows = Array.from({ length: 5 }, (_, index) => {
      const row = reasoningRow()
      row.row.dataset.index = String(index)
      return row
    })
    flow.append(userTurn('old'), ...rows.map(row => row.wrapper), userTurn('latest'))
    const latest = reasoningRow()
    flow.append(latest.wrapper)

    const enhancer = makeEnhancer(false)
    expect(enhancer.foldHistoricalSteps(flow)).toBe(5)
    expect(clicks).toEqual(rows.slice(0, 2).map(row => row.row))
    expect(requestFrame).toHaveBeenCalledOnce()
    expect(frames.size).toBe(1)

    expect(flushNextFrame()).toBe(true)
    expect(clicks).toEqual(rows.slice(0, 4).map(row => row.row))
    expect(frames.size).toBe(1)
    expect(flushNextFrame()).toBe(true)
    expect(clicks).toEqual(rows.map(row => row.row))
    expect(frames.size).toBe(0)
    expect(requestFrame).toHaveBeenCalledTimes(2)
    expect(latest.row.getAttribute('aria-expanded')).toBe('true')

    installFrameQueue()
    const direct = conversation('session-direct')
    const directClicks = recordedClicks(direct.flow)
    const directRows = Array.from({ length: 5 }, () => reasoningRow())
    direct.flow.append(userTurn('old'), ...directRows.map(row => row.wrapper), userTurn('latest'))
    expect(foldHistoricalSteps(direct.flow)).toBe(5)
    expect(directClicks).toEqual(directRows.slice(0, 2).map(row => row.row))
    expect(flushNextFrame()).toBe(true)
    expect(flushNextFrame()).toBe(true)
    expect(directClicks).toEqual(directRows.map(row => row.row))
    expect(frames.size).toBe(0)

    const four = conversation('session-four')
    const fourClicks = recordedClicks(four.flow)
    const fourRows = Array.from({ length: 4 }, () => reasoningRow())
    four.flow.append(userTurn('old'), ...fourRows.map(row => row.wrapper), userTurn('latest'))
    requestFrame.mockClear()
    expect(enhancer.foldHistoricalSteps(four.flow)).toBe(4)
    expect(fourClicks).toEqual(fourRows.map(row => row.row))
    expect(requestFrame).not.toHaveBeenCalled()

    disableAnimationFrames()
    const noRaf = conversation('session-no-raf')
    const noRafClicks = recordedClicks(noRaf.flow)
    const noRafRows = Array.from({ length: 6 }, () => reasoningRow())
    noRaf.flow.append(userTurn('old'), ...noRafRows.map(row => row.wrapper), userTurn('latest'))
    expect(enhancer.foldHistoricalSteps(noRaf.flow)).toBe(6)
    expect(noRafClicks).toEqual(noRafRows.map(row => row.row))
    expect(frames.size).toBe(0)
  })

  it('revalidates closed, detached and hidden targets before later frames', () => {
    const { flow } = conversation()
    const clicks = recordedClicks(flow)
    const rows = Array.from({ length: 6 }, () => reasoningRow())
    flow.append(userTurn('old'), ...rows.map(row => row.wrapper), userTurn('latest'))
    const enhancer = makeEnhancer(false)

    expect(enhancer.foldHistoricalSteps(flow)).toBe(6)
    expect(clicks).toEqual([rows[0]!.row, rows[1]!.row])
    expect(frames.size).toBe(1)

    rows[2]!.row.setAttribute('aria-expanded', 'false')
    rows[3]!.row.remove()
    rows[4]!.row.setAttribute('aria-hidden', 'true')
    expect(flushNextFrame()).toBe(true)
    expect(clicks).toEqual([rows[0]!.row, rows[1]!.row])
    expect(frames.size).toBe(1)
    expect(flushNextFrame()).toBe(true)
    expect(clicks).toEqual([rows[0]!.row, rows[1]!.row, rows[5]!.row])
    expect(frames.size).toBe(0)
  })

  it('cancels prior frames on reinvocation and stops on session or route replacement', () => {
    const { content, flow } = conversation('session-a')
    const clicks = recordedClicks(flow)
    const rows = Array.from({ length: 8 }, () => reasoningRow())
    flow.append(userTurn('old'), ...rows.map(row => row.wrapper), userTurn('latest'))
    const enhancer = makeEnhancer(false)

    expect(enhancer.foldHistoricalSteps(flow)).toBe(8)
    expect(clicks).toEqual([rows[0]!.row, rows[1]!.row])
    const firstFrame = frames.entries().next().value
    expect(firstFrame).toBeDefined()
    const [firstId, firstCallback] = firstFrame!

    expect(enhancer.foldHistoricalSteps(flow)).toBe(6)
    expect(cancelFrame).toHaveBeenCalledWith(firstId)
    expect(clicks).toEqual([rows[0]!.row, rows[1]!.row, rows[2]!.row, rows[3]!.row])
    expect(frames.size).toBe(1)

    firstCallback(32)
    expect(clicks).toEqual([rows[0]!.row, rows[1]!.row, rows[2]!.row, rows[3]!.row])
    expect(frames.size).toBe(1)

    content.setAttribute('data-conversation-session', 'session-b')
    expect(flushNextFrame()).toBe(true)
    expect(clicks).toHaveLength(4)
    expect(frames.size).toBe(0)

    const replacement = conversation('session-c')
    const replacementClicks = recordedClicks(replacement.flow)
    const replacementRows = Array.from({ length: 6 }, () => reasoningRow())
    replacement.flow.append(userTurn('old'), ...replacementRows.map(row => row.wrapper), userTurn('latest'))
    expect(enhancer.foldHistoricalSteps(replacement.flow)).toBe(6)
    expect(replacementClicks).toEqual([replacementRows[0]!.row, replacementRows[1]!.row])
    replacement.flow.remove()
    expect(flushNextFrame()).toBe(true)
    expect(replacementClicks).toEqual([replacementRows[0]!.row, replacementRows[1]!.row])
    expect(frames.size).toBe(0)
  })

  it('wires outline Fold Steps, cancels on disable/destroy, and removes every attached listener', () => {
    const { flow } = conversation()
    const clicks = recordedClicks(flow)
    const rows = Array.from({ length: 8 }, () => reasoningRow())
    flow.append(userTurn('old'), ...rows.map(row => row.wrapper), userTurn('latest'))

    const winAdd = vi.spyOn(window, 'addEventListener')
    const winRemove = vi.spyOn(window, 'removeEventListener')
    const docAdd = vi.spyOn(document, 'addEventListener')
    const docRemove = vi.spyOn(document, 'removeEventListener')
    const enhancer = makeEnhancer(false)
    enhancer.attach()
    const addedWindow = winAdd.mock.calls.slice()
    const addedDocument = docAdd.mock.calls.slice()

    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')?.click()
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-fold')?.click()
    expect(clicks).toEqual([rows[0]!.row, rows[1]!.row])
    const firstPending = frames.entries().next().value
    expect(firstPending).toBeDefined()
    const [firstId, firstCallback] = firstPending!

    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(cancelFrame).toHaveBeenCalledWith(firstId)
    expect(frames.size).toBe(0)
    firstCallback(64)
    expect(clicks).toHaveLength(2)

    enhancer.update(DEFAULT_PRISM_SETTINGS, 'en')
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')?.click()
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-fold')?.click()
    expect(clicks).toEqual(rows.slice(0, 4).map(row => row.row))
    const secondPending = frames.entries().next().value
    expect(secondPending).toBeDefined()
    const [secondId, secondCallback] = secondPending!

    enhancer.destroy()
    expect(cancelFrame).toHaveBeenCalledWith(secondId)
    expect(frames.size).toBe(0)
    secondCallback(96)
    expect(clicks).toHaveLength(4)

    for (const [type, listener, options] of addedWindow as Array<[string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]>) {
      const capture = captureOf(options)
      expect(winRemove.mock.calls.some(call => call[0] === type && call[1] === listener && captureOf(call[2]) === capture)).toBe(true)
    }
    for (const [type, listener, options] of addedDocument as Array<[string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]>) {
      const capture = captureOf(options)
      expect(docRemove.mock.calls.some(call => call[0] === type && call[1] === listener && captureOf(call[2]) === capture)).toBe(true)
    }
  })
})
