// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InlineDiffController } from '../src/theme/client/runtime/inline-diff-client.ts'
import { ThoughtTranslatorController } from '../src/theme/client/runtime/thought-translator.ts'

interface PendingResponse {
  signal: AbortSignal
  answer: (body: Record<string, unknown>) => void
}

const controllers = new Set<{ destroy(): void }>()
const fileUri = 'file:///repo/translated.ts'
let requests: PendingResponse[]
let unexpectedOpen: ReturnType<typeof vi.fn<(event: Event) => void>>

beforeEach(() => {
  vi.useFakeTimers()
  document.head.replaceChildren()
  document.body.replaceChildren()
  requests = []
  unexpectedOpen = vi.fn<(event: Event) => void>()
  window.addEventListener('dsh:prism:omni-open', unexpectedOpen)
  vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise<Response>((resolve) => {
    if (!init?.signal) throw new Error('Controller HTTP request must have an owning signal')
    requests.push({ signal: init.signal, answer: (body) => { resolve(new Response(JSON.stringify(body))) } })
  }))
})

afterEach(() => {
  for (const controller of controllers) controller.destroy()
  controllers.clear()
  window.removeEventListener('dsh:prism:omni-open', unexpectedOpen)
  window.getSelection()?.removeAllRanges()
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function startDiff(onOpenInSidebar?: (path: string) => void) {
  const row = document.createElement('div')
  row.setAttribute('data-variant', 'edit')
  row.setAttribute('data-file-path', 'src/input.ts')
  const trigger = document.createElement('button')
  trigger.setAttribute('data-testid', 'diff-line-count')
  trigger.textContent = '+1 -0'
  row.append(trigger)
  document.body.append(row)
  const controller = new InlineDiffController({
    enabled: true, localeCode: 'en', getWorkspaceRoot: () => '/repo', onOpenInSidebar,
  })
  controllers.add(controller)
  trigger.click()
  return controller
}

function startThought(onOpenOmni?: (path: string) => void) {
  const block = document.createElement('div')
  block.setAttribute('data-variant', 'think')
  const body = document.createElement('div')
  body.setAttribute('data-reasoning-content', '')
  body.textContent = 'Original reasoning'
  block.append(body)
  document.body.append(block)
  const controller = new ThoughtTranslatorController({
    mode: 'machine', trigger: 'preload', view: 'immersive', localeCode: 'en',
    translateToolSummaries: false, translateTitles: false, onOpenOmni,
  })
  controllers.add(controller)
  return controller
}

async function answerDiff(): Promise<HTMLElement> {
  expect(requests).toHaveLength(1)
  requests[0]!.answer({ ok: true, filePath: '/resolved/host.ts', mode: 'git-diff', lines: [] })
  await vi.advanceTimersByTimeAsync(0)
  return document.querySelector<HTMLElement>('[data-testid="prism-inline-diff-card"]')!
}

async function answerThought(): Promise<HTMLElement> {
  expect(requests).toHaveLength(1)
  requests[0]!.answer({ ok: true, translatedText: `Read ${fileUri} now` })
  await vi.advanceTimersByTimeAsync(100)
  return document.querySelector<HTMLElement>('.ag-prism-thought-translated')!
}

function sidebar(card: HTMLElement): HTMLButtonElement | null {
  return card.querySelector('[data-prism-diff-open-sidebar]')
}

function menuAction(card: HTMLElement): HTMLButtonElement | undefined {
  card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  return [...document.querySelectorAll<HTMLButtonElement>('.ag-cs-diff-ctx-menu button')]
    .find(button => button.textContent === 'Open in Sidebar')
}

function assertPlainFile(container: HTMLElement): HTMLElement {
  const token = container.querySelector<HTMLElement>('[data-file-uri]')!
  expect(token.tagName).toBe('SPAN')
  expect(token.textContent).toBe(fileUri)
  expect(token.tabIndex).toBe(-1)
  expect(token.hasAttribute('role')).toBe(false)
  expect(token.classList.contains('ag-prism-file-pill')).toBe(false)
  const selection = window.getSelection()!
  const range = document.createRange()
  range.selectNodeContents(token)
  selection.removeAllRanges()
  selection.addRange(range)
  expect(selection.toString()).toBe(fileUri)
  selection.removeAllRanges()
  return token
}

describe('Diff sidebar action availability', () => {
  it('omits card and menu opening actions when no callback is supported, retaining other actions', async () => {
    startDiff()
    const card = await answerDiff()
    expect(sidebar(card)).toBeNull()
    expect(menuAction(card)).toBeUndefined()
    expect([...document.querySelectorAll('.ag-cs-diff-ctx-menu button')].map(button => button.textContent))
      .toEqual(['Copy Diff Text', 'Copy Path', 'Expand All Hunks', 'Fold All Hunks'])
    expect(card.querySelectorAll('.ag-cs-inline-diff-actions button')).toHaveLength(3)
    expect(unexpectedOpen).not.toHaveBeenCalled()
  })

  it('updates the existing card and menu on/off/on without HTTP and retires old handlers', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const latest = vi.fn()
    const controller = startDiff(first)
    const card = await answerDiff()
    const oldButton = sidebar(card)!
    const oldMenuAction = menuAction(card)!
    oldButton.click()
    expect(first).toHaveBeenCalledExactlyOnceWith('/resolved/host.ts')
    controller.configure({ onOpenInSidebar: undefined })
    expect(sidebar(card)).toBeNull()
    expect(document.querySelector('.ag-cs-diff-ctx-menu')).toBeNull()
    expect(menuAction(card)).toBeUndefined()
    oldButton.click()
    oldMenuAction.click()
    expect(first).toHaveBeenCalledOnce()
    controller.configure({ localeCode: 'en' })
    expect(sidebar(card)).toBeNull()
    controller.configure({ onOpenInSidebar: second })
    expect(document.querySelector('[data-testid="prism-inline-diff-card"]')).toBe(card)
    expect(card.querySelectorAll('[data-prism-diff-open-sidebar]')).toHaveLength(1)
    const restored = sidebar(card)!
    oldButton.click()
    oldMenuAction.click()
    expect(second).not.toHaveBeenCalled()
    restored.click()
    expect(second).toHaveBeenCalledExactlyOnceWith('/resolved/host.ts')
    controller.configure({ onOpenInSidebar: latest })
    expect(sidebar(card)).toBe(restored)
    restored.click()
    expect(latest).toHaveBeenCalledExactlyOnceWith('/resolved/host.ts')
    expect(menuAction(card)).toBeDefined()
    await vi.advanceTimersByTimeAsync(200)
    expect(requests).toHaveLength(1)
    expect(unexpectedOpen).not.toHaveBeenCalled()
    controller.destroy()
    restored.click()
    expect(latest).toHaveBeenCalledOnce()
  })

  it('uses current availability when an existing request settles without abort or a second fetch', async () => {
    const open = vi.fn()
    const controller = startDiff(open)
    controller.configure({ onOpenInSidebar: undefined })
    expect(requests[0]!.signal.aborted).toBe(false)
    const card = await answerDiff()
    expect(sidebar(card)).toBeNull()
    controller.configure({ onOpenInSidebar: open })
    sidebar(card)!.click()
    expect(open).toHaveBeenCalledExactlyOnceWith('/resolved/host.ts')
    expect(requests).toHaveLength(1)
    expect(unexpectedOpen).not.toHaveBeenCalled()
  })
})

describe('Thought file action availability', () => {
  it('preserves focus on callback replacement and restores keyboard availability without stealing focus after revocation', async () => {
    const controller = startThought(vi.fn())
    const container = await answerThought()
    const button = container.querySelector<HTMLButtonElement>('button[data-file-uri]')!
    button.focus()
    expect(document.activeElement).toBe(button)
    controller.configure({ onOpenOmni: vi.fn() })
    expect(container.querySelector('[data-file-uri]')).toBe(button)
    expect(document.activeElement).toBe(button)
    controller.configure({ onOpenOmni: undefined })
    const plain = assertPlainFile(container)
    expect(button.isConnected).toBe(false)
    expect(document.activeElement).not.toBe(button)
    plain.focus()
    expect(document.activeElement).not.toBe(plain)
    const nativeButton = document.createElement('button')
    nativeButton.textContent = 'Native action'
    document.body.append(nativeButton)
    nativeButton.focus()
    const open = vi.fn()
    controller.configure({ onOpenOmni: open })
    const restored = container.querySelector<HTMLButtonElement>('button[data-file-uri]')!
    expect(document.activeElement).toBe(nativeButton)
    expect(restored.tabIndex).toBe(0)
    expect(restored.disabled).toBe(false)
    restored.focus()
    expect(document.activeElement).toBe(restored)
    restored.click()
    expect(open).toHaveBeenCalledExactlyOnceWith(fileUri)
    await vi.advanceTimersByTimeAsync(200)
    expect(requests).toHaveLength(1)
    expect(document.activeElement).toBe(restored)
  })

  it('renders selectable nonfocusable file text without an implicit global opening event', async () => {
    startThought()
    const container = await answerThought()
    assertPlainFile(container).click()
    await vi.advanceTimersByTimeAsync(100)
    expect(container.querySelector('button[data-file-uri]')).toBeNull()
    expect(requests).toHaveLength(1)
    expect(unexpectedOpen).not.toHaveBeenCalled()
  })

  it('updates existing file tokens on/off/on without translating again and retires old handlers', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const latest = vi.fn()
    const controller = startThought(first)
    const container = await answerThought()
    const text = container.textContent
    const oldButton = container.querySelector<HTMLButtonElement>('button[data-file-uri]')!
    oldButton.click()
    expect(first).toHaveBeenCalledExactlyOnceWith(fileUri)
    controller.configure({ onOpenOmni: undefined })
    const plain = assertPlainFile(container)
    plain.click()
    oldButton.click()
    expect(first).toHaveBeenCalledOnce()
    controller.configure({ view: 'immersive' })
    expect(container.querySelector('[data-file-uri]')).toBe(plain)
    controller.configure({ onOpenOmni: second })
    expect(document.querySelector('.ag-prism-thought-translated')).toBe(container)
    expect(container.textContent).toBe(text)
    const restored = container.querySelector<HTMLButtonElement>('button[data-file-uri]')!
    oldButton.click()
    plain.click()
    expect(second).not.toHaveBeenCalled()
    restored.click()
    expect(second).toHaveBeenCalledExactlyOnceWith(fileUri)
    controller.configure({ onOpenOmni: latest })
    expect(container.querySelector('button[data-file-uri]')).toBe(restored)
    restored.click()
    expect(latest).toHaveBeenCalledExactlyOnceWith(fileUri)
    await vi.advanceTimersByTimeAsync(200)
    expect(requests).toHaveLength(1)
    expect(unexpectedOpen).not.toHaveBeenCalled()
    controller.destroy()
    restored.click()
    expect(latest).toHaveBeenCalledOnce()
  })

  it('uses current availability for a pending translation without aborting or requesting it again', async () => {
    const open = vi.fn()
    const controller = startThought(open)
    controller.configure({ onOpenOmni: undefined })
    expect(requests[0]!.signal.aborted).toBe(false)
    const container = await answerThought()
    assertPlainFile(container)
    controller.configure({ onOpenOmni: open })
    container.querySelector<HTMLButtonElement>('button[data-file-uri]')!.click()
    expect(open).toHaveBeenCalledExactlyOnceWith(fileUri)
    await vi.advanceTimersByTimeAsync(200)
    expect(requests).toHaveLength(1)
    expect(unexpectedOpen).not.toHaveBeenCalled()
  })
})
