// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Added 2026-12-16: session-identity fencing, cross-menu coordination, focus and listener lifecycle.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ContextMenuBtwController, type ContextMenuBtwConfig } from '../src/theme/client/runtime/context-menu-btw.ts'
import { PrismEngines } from '../src/theme/client/runtime/engines.ts'
import * as contextMenuFactory from '../src/theme/client/deferred/context-menu.ts'
import { DEFAULT_PRISM_SETTINGS, type PrismSettings } from '../src/theme/shared/schema.ts'

const controllers: ContextMenuBtwController[] = []
const engineInstances: PrismEngines[] = []

function createController(config: Partial<ContextMenuBtwConfig> = {}): ContextMenuBtwController {
  const controller = new ContextMenuBtwController({
    enabled: true,
    localeCode: 'en',
    hasActiveSession: () => true,
    hasCommand: () => true,
    ...config,
  })
  controllers.push(controller)
  return controller
}

function setupDom(session: string | null = null) {
  const content = document.createElement('main')
  content.setAttribute('data-conversation-content', '')
  if (session !== null) content.setAttribute('data-conversation-session', session)
  const message = document.createElement('div')
  message.setAttribute('data-assistant-markdown', '')
  message.textContent = 'Native message text'
  content.appendChild(message)
  const composer = document.createElement('textarea')
  composer.setAttribute('data-testid', 'composer-input')
  document.body.append(content, composer)
  return { content, message, composer }
}

function openMenu(target: EventTarget, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, clientX: 40, clientY: 50, ...init,
  })
  target.dispatchEvent(event)
  return event
}

function key(keyValue: string, target: EventTarget = document, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: keyValue, bubbles: true, cancelable: true, ...init,
  })
  target.dispatchEvent(event)
  return event
}

function action(id: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(`[data-prism-ctx-action="${id}"]`)
}

function actionIds(): string[] {
  return [...document.querySelectorAll<HTMLButtonElement>('[data-prism-ctx-action]')]
    .map(button => button.getAttribute('data-prism-ctx-action') ?? '')
}

function wasRemoved(
  removeSpy: ReturnType<typeof vi.spyOn>,
  addCall: readonly unknown[],
): boolean {
  return removeSpy.mock.calls.some(call =>
    call[0] === addCall[0] && call[1] === addCall[1] && call[2] === addCall[2])
}

beforeEach(() => {
  document.body.replaceChildren()
  window.getSelection()?.removeAllRanges()
  window.history.replaceState({}, '', '/context-menu-client-spec')
})

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy()
  for (const engines of engineInstances.splice(0)) engines.destroy()
  document.body.replaceChildren()
  window.getSelection()?.removeAllRanges()
  Reflect.deleteProperty(window, '__agPrismInlineDiff')
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('context menu session fencing and coordination', () => {
  it('fences stale rows across same-URL session switches with a reused source and identical commands', () => {
    const { message, composer } = setupDom()
    let session = 'session-a'
    const available = new Set(['plan', 'compact'])
    createController({
      getSessionId: () => session,
      hasCommand: name => available.has(name),
    })

    expect(openMenu(message).defaultPrevented).toBe(true)
    expect(actionIds()).toEqual(['copy', 'plan', 'compact'])

    // Same URL, same source element, same command catalog, different session.
    session = 'session-b'
    action('plan')?.click()
    expect(composer.value).toBe('')
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    expect(openMenu(message).defaultPrevented).toBe(true)
    expect(actionIds()).toEqual(['copy', 'plan', 'compact'])
    action('compact')?.click()
    expect(composer.value).toBe('/compact')
  })

  it('uses native data-conversation-session as fallback, closes on source replacement and invents no identity', async () => {
    const { content, message, composer } = setupDom('session-a')
    createController({
      getSessionId: () => { throw new Error('native getter unavailable') },
    })

    expect(openMenu(message).defaultPrevented).toBe(true)
    const stalePlan = action('plan')
    expect(stalePlan).not.toBeNull()

    content.setAttribute('data-conversation-session', 'session-b')
    await vi.waitFor(() => { expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull() })
    stalePlan?.click()
    expect(composer.value).toBe('')

    // With no getter and no native session attribute, the controller never fabricates an ID.
    // Moving the reused source into a different conversation root invalidates its retained menu.
    content.removeAttribute('data-conversation-session')
    expect(openMenu(message).defaultPrevented).toBe(true)
    expect(content.hasAttribute('data-conversation-session')).toBe(false)
    const staleCompact = action('compact')
    const nextContent = document.createElement('main')
    nextContent.setAttribute('data-conversation-content', '')
    nextContent.appendChild(message)
    content.replaceWith(nextContent)
    expect(message.isConnected).toBe(true)
    await vi.waitFor(() => { expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull() })
    staleCompact?.click()
    expect(composer.value).toBe('')

    // Replacing the source node itself also invalidates the retained menu.
    expect(openMenu(message).defaultPrevented).toBe(true)
    const staleReplacement = action('compact')
    const replacement = message.cloneNode(true) as HTMLElement
    message.replaceWith(replacement)
    await vi.waitFor(() => { expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull() })
    staleReplacement?.click()
    expect(composer.value).toBe('')

    expect(openMenu(replacement).defaultPrevented).toBe(true)
    action('compact')?.click()
    expect(composer.value).toBe('/compact')
  })

  it('revalidates getter changes on configure, restores focus and leaves mismatched native menus untouched', () => {
    const { content, message, composer } = setupDom('session-a')
    let activeSession = 'session-a'
    const controller = createController({
      getSessionId: () => activeSession,
      hasCommand: () => true,
    })
    message.tabIndex = 0
    message.focus()
    expect(openMenu(message).defaultPrevented).toBe(true)
    key('ArrowDown')
    expect(document.activeElement).toBe(action('copy'))

    activeSession = 'session-b'
    controller.configure({})
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    expect(document.activeElement).toBe(message)

    // The reused source still belongs to session-a while the active session is session-b:
    // leave the native/browser context menu untouched instead of hijacking it.
    const mismatched = openMenu(message)
    expect(mismatched.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    content.setAttribute('data-conversation-session', 'session-b')
    expect(openMenu(message).defaultPrevented).toBe(true)
    action('compact')?.click()
    expect(composer.value).toBe('/compact')
  })

  it('rechecks changed command catalogs before activation and refreshes rows on reopen', () => {
    const { message, composer } = setupDom()
    const available = new Set(['plan', 'compact', 'btw'])
    createController({ hasCommand: name => available.has(name) })

    expect(openMenu(message).defaultPrevented).toBe(true)
    expect(actionIds()).toEqual(['copy', 'btw', 'plan', 'compact'])
    available.delete('plan')
    action('plan')?.click()
    expect(composer.value).toBe('')
    expect(document.querySelector('[data-testid="prism-ctx-toast"]')?.textContent).toContain('unavailable')
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    available.add('learn')
    expect(openMenu(message).defaultPrevented).toBe(true)
    expect(actionIds()).toEqual(['copy', 'btw', 'compact', 'learn'])
    action('compact')?.click()
    expect(composer.value).toBe('/compact')
  })

  it('coordinates through ag-prism:ctx-open, the optional inline-diff hook and inserted plugin overlays', async () => {
    const { message } = setupDom()
    const hook = vi.fn()
    Object.defineProperty(window, '__agPrismInlineDiff', {
      configurable: true,
      value: { closeMenuIfOpen: hook },
    })
    const emitted: unknown[] = []
    const onOpen = (event: Event) => { emitted.push((event as CustomEvent<unknown>).detail) }
    window.addEventListener('ag-prism:ctx-open', onOpen)
    createController()

    try {
      message.tabIndex = 0
      message.focus()
      expect(openMenu(message).defaultPrevented).toBe(true)
      expect(hook).toHaveBeenCalledOnce()
      expect(emitted).toContainEqual({ source: 'btw' })
      expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()

      key('ArrowDown')
      expect(document.activeElement).toBe(action('copy'))
      window.dispatchEvent(new CustomEvent('ag-prism:ctx-open', { detail: { source: 'inline-diff' } }))
      expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
      expect(document.activeElement).toBe(message)

      // Native menus remain browser/native-owned and never close or own the plugin menu.
      expect(openMenu(message).defaultPrevented).toBe(true)
      const nativeMenu = document.createElement('div')
      nativeMenu.setAttribute('role', 'menu')
      document.body.appendChild(nativeMenu)
      await Promise.resolve()
      expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()

      // A programmatically inserted plugin menu (even inside a wrapper portal) closes this menu.
      const portal = document.createElement('div')
      const omniMenu = document.createElement('div')
      omniMenu.className = 'ag-omni-menu'
      portal.appendChild(omniMenu)
      document.body.appendChild(portal)
      await vi.waitFor(() => { expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull() })
      expect(nativeMenu.isConnected).toBe(true)

      expect(openMenu(message).defaultPrevented).toBe(true)
      const diffMenu = document.createElement('div')
      diffMenu.className = 'ag-cs-diff-ctx-menu'
      document.body.appendChild(diffMenu)
      await vi.waitFor(() => { expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull() })
      expect(nativeMenu.isConnected).toBe(true)

      // A failing optional foreign hook must not block opening the owned menu.
      Object.defineProperty(window, '__agPrismInlineDiff', {
        configurable: true,
        value: { closeMenuIfOpen: () => { throw new Error('broken foreign hook') } },
      })
      expect(openMenu(message).defaultPrevented).toBe(true)
      expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    } finally {
      window.removeEventListener('ag-prism:ctx-open', onOpen)
    }
  })

  it('restores focus on Escape and actions while ordinary blur only dismisses and keeps reopening available', async () => {
    const { content, message, composer } = setupDom()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } })
    createController()
    message.tabIndex = 0
    message.focus()

    expect(openMenu(message).defaultPrevented).toBe(true)
    key('ArrowDown')
    expect(document.activeElement).toBe(action('copy'))
    const escape = key('Escape')
    expect(escape.defaultPrevented).toBe(true)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    expect(document.activeElement).toBe(message)

    // A previously handled Escape belongs to the other handler; the menu stays open.
    const consumeEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') event.preventDefault()
    }
    window.addEventListener('keydown', consumeEscape, true)
    try {
      expect(openMenu(message).defaultPrevented).toBe(true)
      expect(key('Escape').defaultPrevented).toBe(true)
      expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    } finally {
      window.removeEventListener('keydown', consumeEscape, true)
    }
    key('Escape')
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    // Keyboard activation restores the opener before the copy action runs.
    message.focus()
    expect(openMenu(message).defaultPrevented).toBe(true)
    key('ArrowDown')
    key('Enter')
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledWith('Native message text')
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    expect(document.activeElement).toBe(message)

    // Blur and an explicit native bypass dismiss without disabling the controller.
    message.focus()
    expect(openMenu(message).defaultPrevented).toBe(true)
    window.dispatchEvent(new Event('blur'))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    expect(openMenu(message).defaultPrevented).toBe(true)
    const bypass = openMenu(message, { shiftKey: true })
    expect(bypass.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    expect(openMenu(message).defaultPrevented).toBe(true)
    const openMenuEl = document.querySelector<HTMLElement>('.ag-cs-ctx-menu')
    expect(openMenuEl).not.toBeNull()
    openMenuEl?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    openMenuEl?.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    document.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    // Reopening from a focused menu row preserves the original conversation opener.
    const secondMessage = document.createElement('div')
    secondMessage.setAttribute('data-assistant-markdown', '')
    secondMessage.textContent = 'Second message'
    content.appendChild(secondMessage)
    message.focus()
    expect(openMenu(message).defaultPrevented).toBe(true)
    key('ArrowDown')
    expect(document.activeElement).toBe(action('copy'))
    expect(openMenu(secondMessage).defaultPrevented).toBe(true)
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    key('Escape')
    expect(document.activeElement).toBe(message)

    // Composer focus after a normal command action remains native-owned.
    expect(openMenu(message).defaultPrevented).toBe(true)
    action('compact')?.click()
    expect(composer.value).toBe('/compact')
    expect(document.activeElement).toBe(composer)
  })

  it('cleans up open-only listeners, observers and retained rows across disable, destroy and re-enable', () => {
    const addDoc = vi.spyOn(document, 'addEventListener')
    const removeDoc = vi.spyOn(document, 'removeEventListener')
    const addWin = vi.spyOn(window, 'addEventListener')
    const removeWin = vi.spyOn(window, 'removeEventListener')
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    const { message, composer } = setupDom()
    const controller = createController()

    expect(openMenu(message).defaultPrevented).toBe(true)
    expect(observe).toHaveBeenCalled()
    const stalePlan = action('plan')
    controller.configure({ enabled: false })
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    stalePlan?.click()
    expect(composer.value).toBe('')
    expect(disconnect).toHaveBeenCalled()

    for (const type of ['pointerdown', 'keydown', 'scroll']) {
      const calls = addDoc.mock.calls.filter(([name]) => name === type)
      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) expect(wasRemoved(removeDoc, call)).toBe(true)
    }
    for (const type of ['blur', 'resize', 'ag-prism:ctx-open']) {
      const calls = addWin.mock.calls.filter(([name]) => name === type)
      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) expect(wasRemoved(removeWin, call)).toBe(true)
    }
    const contextAdds = addDoc.mock.calls.filter(([name]) => name === 'contextmenu')
    const contextRemoves = removeDoc.mock.calls.filter(([name]) => name === 'contextmenu')
    expect(contextAdds).toHaveLength(1)
    expect(contextRemoves).toHaveLength(1)
    expect(wasRemoved(removeDoc, contextAdds[0]!)).toBe(true)

    controller.configure({ enabled: true })
    controller.configure({ enabled: true })
    expect(addDoc.mock.calls.filter(([name]) => name === 'contextmenu')).toHaveLength(2)
    expect(openMenu(message).defaultPrevented).toBe(true)
    const staleCompact = action('compact')
    controller.destroy()
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    staleCompact?.click()
    expect(composer.value).toBe('')
    expect(openMenu(message).defaultPrevented).toBe(false)

    expect(disconnect.mock.calls.length).toBe(2)
    const removedContextAdds = addDoc.mock.calls.filter(([name]) => name === 'contextmenu')
    const finalContextRemoves = removeDoc.mock.calls.filter(([name]) => name === 'contextmenu')
    expect(finalContextRemoves).toHaveLength(2)
    for (const call of removedContextAdds) expect(wasRemoved(removeDoc, call)).toBe(true)
    for (const type of ['pointerdown', 'keydown', 'scroll']) {
      for (const call of addDoc.mock.calls.filter(([name]) => name === type)) {
        expect(wasRemoved(removeDoc, call)).toBe(true)
      }
    }
    for (const type of ['blur', 'resize', 'ag-prism:ctx-open']) {
      for (const call of addWin.mock.calls.filter(([name]) => name === type)) {
        expect(wasRemoved(removeWin, call)).toBe(true)
      }
    }
  })

  it('wires the live native active-session getter through PrismEngines into context-menu fencing', async () => {
    const { message, composer } = setupDom()
    let session = 'engine-session-a'
    const errors: unknown[] = []
    const settings: PrismSettings = {
      ...DEFAULT_PRISM_SETTINGS,
      contextMenu: true,
      inlineDiff: 'off',
      omniModule: 'off',
      thoughtTranslate: 'off',
      effortSliderModule: 'off',
    }
    const engines = new PrismEngines({
      loadModule: async id => {
        if (id.endsWith('/context-menu')) return contextMenuFactory
        throw new Error(`Unexpected deferred module: ${id}`)
      },
      onModuleError: error => errors.push(error),
      onOpenOmniPane: vi.fn(),
      doc: document,
      win: window,
      settings,
      localeCode: 'en',
      betaState: {},
      getSessions: () => undefined,
      getWorkspaceRoot: () => undefined,
      hasActiveSession: () => true,
      getActiveSessionId: () => session,
      hasCommand: () => true,
      isStreamingActive: () => false,
    })
    engineInstances.push(engines)
    engines.configureOptional(settings, 'en', { toolSummaries: false, titles: false })

    await vi.waitFor(() => { expect(openMenu(message).defaultPrevented).toBe(true) })
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    session = 'engine-session-b'
    action('plan')?.click()
    expect(composer.value).toBe('')
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    expect(openMenu(message).defaultPrevented).toBe(true)
    action('compact')?.click()
    expect(composer.value).toBe('/compact')
    expect(errors).toEqual([])
  })
})
