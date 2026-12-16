// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OmniController } from '../src/theme/client/runtime/omni-client.ts'
import { OmniSidePane } from '../src/theme/client/ui/OmniSidePane.tsx'

describe('OmniController & OmniSidePane', () => {
  let ctrl: OmniController | null = null

  beforeEach(() => {
    document.head.replaceChildren()
    document.body.replaceChildren()
    const meta = document.createElement('meta')
    meta.name = 'dsh-prism-api-token'
    meta.content = 'omni-tok'
    document.head.appendChild(meta)
  })

  afterEach(() => {
    cleanup()
    ctrl?.destroy()
    ctrl = null
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('detects bare URLs & local paths via autolink fallback, inverts target on Ctrl/Cmd+Click, and offers @mention menu', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm1')
    msg.textContent = 'See https://deepseek.com/docs and /workspace/src/app.ts'
    const composer = document.createElement('textarea')
    composer.setAttribute('data-testid', 'composer-input')
    document.body.append(msg, composer)

    const opened: string[] = []
    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'builtin',
      localeCode: 'en',
      getWorkspaceRoot: () => '/workspace',
      onOpenPane: (detail) => { opened.push(detail.target) },
    })

    const autolinks = document.querySelectorAll<HTMLElement>('.ag-omni-autolink')
    expect(autolinks.length).toBe(2)

    // Plain click opens builtin
    autolinks[0]?.click()
    expect(opened).toEqual(['https://deepseek.com/docs'])

    // Ctrl+Click inverts builtin -> external RPC
    autolinks[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    await Promise.resolve()
    expect(fetchSpy).toHaveBeenCalledWith('/prism-api/omni/rpc', expect.objectContaining({ method: 'POST' }))

    // Right-click opens .ag-omni-menu with @mention
    autolinks[1]?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 }))
    const menu = document.querySelector('.ag-omni-menu')
    expect(menu).not.toBeNull()
    menu?.querySelectorAll<HTMLButtonElement>('.ag-cs-ctx-menu-item')[0]?.click()
    expect(composer.value).toContain('@/workspace/src/app.ts')

    // Disable restores raw text nodes losslessly
    ctrl.configure({ enabled: false })
    expect(document.querySelectorAll('.ag-omni-autolink').length).toBe(0)
    expect(msg.textContent).toBe('See https://deepseek.com/docs and /workspace/src/app.ts')
  })

  it('normalizes local file URIs before external-open RPC while leaving remote file hosts to host rejection', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => (
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    ))
    const anchor = document.createElement('a')
    anchor.textContent = 'file target'
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-file-external')
    msg.appendChild(anchor)
    document.body.appendChild(msg)
    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'external',
      localeCode: 'en',
      getWorkspaceRoot: () => '/workspace',
    })

    const clickExternal = async (href: string): Promise<{ action: string; target: string }> => {
      anchor.setAttribute('href', href)
      anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      await Promise.resolve()
      const init = fetchSpy.mock.calls.at(-1)?.[1] as RequestInit | undefined
      return JSON.parse(String(init?.body)) as { action: string; target: string }
    }

    expect(await clickExternal('file:///workspace/docs/guide.ts')).toEqual({
      action: 'openExternal',
      target: '/workspace/docs/guide.ts',
    })
    expect(await clickExternal('file:///workspace/my%20guide.ts')).toEqual({
      action: 'openExternal',
      target: '/workspace/my guide.ts',
    })
    expect(await clickExternal('file:///C:/work/page.ts')).toEqual({
      action: 'openExternal',
      target: 'C:\\work\\page.ts',
    })
    expect(await clickExternal('file://server/share/file.ts')).toEqual({
      action: 'openExternal',
      target: 'file://server/share/file.ts',
    })
  })

  it('measures menu bounds, roves and activates menu items by keyboard, restores focus, and dismisses on viewport changes', () => {
    const originalWidth = window.innerWidth
    const originalHeight = window.innerHeight
    const rect = (width: number, height: number): DOMRect => ({
      x: 0, y: 0, width, height, top: 0, left: 0, right: width, bottom: height,
      toJSON: () => ({}),
    })
    const trigger = document.createElement('button')
    trigger.textContent = 'Trigger'
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-menu')
    msg.textContent = 'See https://deepseek.com/docs'
    document.body.append(trigger, msg)

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 640 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 480 })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('ag-omni-menu') ? rect(260, 180) : rect(0, 0)
    })
    const opened = vi.fn()
    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'builtin',
      localeCode: 'en',
      getWorkspaceRoot: () => '/workspace',
      onOpenPane: opened,
    })
    trigger.focus()

    const openMenu = (): HTMLElement => {
      const target = msg.querySelector<HTMLElement>('.ag-omni-autolink') ?? msg
      target.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 620, clientY: 460,
      }))
      return document.querySelector<HTMLElement>('.ag-omni-menu')!
    }
    const press = (key: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      const target = document.activeElement ?? document
      target.dispatchEvent(event)
      return event
    }

    try {
      let menu = openMenu()
      expect(menu.style.left).toBe('372px')
      expect(menu.style.top).toBe('292px')
      const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      expect(items).toHaveLength(4)
      expect(items.every(item => item.getAttribute('role') === 'menuitem')).toBe(true)
      expect(items[0]!.getAttribute('data-active')).toBe('1')
      expect(items[0]!.tabIndex).toBe(0)
      expect(items.slice(1).every(item => item.tabIndex === -1)).toBe(true)
      expect(document.activeElement).toBe(items[0])

      press('ArrowDown')
      expect(document.activeElement).toBe(items[1])
      expect(items[1]!.getAttribute('data-active')).toBe('1')
      press('End')
      expect(document.activeElement).toBe(items[3])
      press('ArrowDown')
      expect(document.activeElement).toBe(items[0])
      press('ArrowUp')
      expect(document.activeElement).toBe(items[3])
      press('Home')
      expect(document.activeElement).toBe(items[0])
      press('ArrowDown')
      press('Enter')
      expect(document.querySelector('.ag-omni-menu')).toBeNull()
      expect(opened).toHaveBeenLastCalledWith(expect.objectContaining({ target: 'https://deepseek.com/docs' }))
      expect(document.activeElement).toBe(trigger)

      openMenu()
      press('ArrowDown')
      press(' ')
      expect(opened).toHaveBeenCalledTimes(2)
      expect(document.activeElement).toBe(trigger)

      openMenu()
      const escape = press('Escape')
      expect(escape.defaultPrevented).toBe(true)
      expect(document.querySelector('.ag-omni-menu')).toBeNull()
      expect(document.activeElement).toBe(trigger)

      for (const type of ['scroll', 'blur', 'resize'] as const) {
        menu = openMenu()
        window.dispatchEvent(new Event(type))
        expect(menu.isConnected).toBe(false)
        expect(document.querySelector('.ag-omni-menu')).toBeNull()
      }
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight })
    }
  })

  it('closes only the open menu on the first Escape and closes the focused pane on the second', () => {
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-escape-order')
    msg.textContent = 'Open https://one.example and https://two.example'
    document.body.appendChild(msg)
    render(<OmniSidePane enabled localeCode="en" />)
    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'builtin',
      localeCode: 'en',
      getWorkspaceRoot: () => undefined,
    })
    const links = [...document.querySelectorAll<HTMLElement>('.ag-omni-autolink')]
    links[0]!.focus()
    act(() => { links[0]!.click() })
    const close = screen.getByTestId('prism-omni-close')
    expect(document.activeElement).toBe(close)

    act(() => {
      links[1]!.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 10, clientY: 10,
      }))
    })
    const menu = document.querySelector<HTMLElement>('.ag-omni-menu')!
    expect(document.activeElement).toBe(menu.querySelector('[role="menuitem"]'))

    const firstEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => { document.activeElement!.dispatchEvent(firstEscape) })
    expect(firstEscape.defaultPrevented).toBe(true)
    expect(document.querySelector('.ag-omni-menu')).toBeNull()
    expect(screen.getByTestId('prism-omni-side-pane')).toBeTruthy()
    expect(document.activeElement).toBe(close)

    const secondEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => { document.activeElement!.dispatchEvent(secondEscape) })
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
    expect(document.activeElement).toBe(links[0])
  })

  it('preserves native HTTP(S) anchor context menus and ignores handled or modified link events', () => {
    const opened = vi.fn()
    document.body.innerHTML = `
      <div data-message-id="m-native-menu">
        <a href="https://example.test/native">Native link</a>
        <div class="ag-prism-thought-overlay">
          <a href="https://example.test/thought">Thought link</a>
        </div>
        <span class="ag-omni-autolink" data-omni-target="https://example.test/bare">https://example.test/bare</span>
      </div>
    `
    const nativeAnchor = document.querySelector<HTMLAnchorElement>('a[href="https://example.test/native"]')!
    const thoughtAnchor = document.querySelector<HTMLAnchorElement>('a[href="https://example.test/thought"]')!
    const bare = document.querySelector<HTMLElement>('.ag-omni-autolink')!

    ctrl = new OmniController({
      enabled: true, linkTarget: 'builtin', localeCode: 'en',
      getWorkspaceRoot: () => undefined, onOpenPane: opened,
    })

    const nativeMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 18 })
    nativeAnchor.dispatchEvent(nativeMenu)
    expect(nativeMenu.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-omni-menu')).toBeNull()

    const thoughtMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 18 })
    thoughtAnchor.dispatchEvent(thoughtMenu)
    expect(thoughtMenu.defaultPrevented).toBe(true)
    expect(document.querySelector('.ag-omni-menu')).not.toBeNull()

    // Right-clicking a native anchor dismisses an existing Omni menu and leaves the event to the browser.
    const dismissNative = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 18 })
    nativeAnchor.dispatchEvent(dismissNative)
    expect(dismissNative.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-omni-menu')).toBeNull()

    // Another handler claiming contextmenu prevents Omni from opening.
    const handledMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 18 })
    handledMenu.preventDefault()
    thoughtAnchor.dispatchEvent(handledMenu)
    expect(document.querySelector('.ag-omni-menu')).toBeNull()

    const handledClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    handledClick.preventDefault()
    bare.dispatchEvent(handledClick)
    bare.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 }))
    bare.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))
    bare.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }))
    expect(opened).not.toHaveBeenCalled()

    bare.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(opened).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ target: 'https://example.test/bare' }))
  })

  it('hardens menu keyboard handling, restores focus on Tab, and retires stale menu actions', () => {
    const trigger = document.createElement('button')
    trigger.textContent = 'Trigger'
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-keys')
    msg.textContent = 'See https://deepseek.com/docs'
    document.body.append(trigger, msg)
    const opened = vi.fn()
    ctrl = new OmniController({
      enabled: true, linkTarget: 'builtin', localeCode: 'en',
      getWorkspaceRoot: () => '/workspace', onOpenPane: opened,
    })
    trigger.focus()
    const target = msg.querySelector<HTMLElement>('.ag-omni-autolink')!
    const openMenu = (): HTMLElement => {
      target.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 20, clientY: 20,
      }))
      return document.querySelector<HTMLElement>('.ag-omni-menu')!
    }

    let menu = openMenu()
    let items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    const ime = new KeyboardEvent('keydown', {
      key: 'ArrowDown', bubbles: true, cancelable: true, isComposing: true,
    })
    items[0]!.dispatchEvent(ime)
    expect(ime.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(items[0])

    const ctrlDown = new KeyboardEvent('keydown', {
      key: 'ArrowDown', ctrlKey: true, bubbles: true, cancelable: true,
    })
    items[0]!.dispatchEvent(ctrlDown)
    expect(ctrlDown.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(items[0])

    const handledEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    handledEscape.preventDefault()
    items[0]!.dispatchEvent(handledEscape)
    expect(document.querySelector('.ag-omni-menu')).not.toBeNull()

    // A stale row must not run after the menu was dismissed; Tab restores the opener without blocking native tabbing.
    const staleItem = items[1]!
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    items[0]!.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-omni-menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    staleItem.click()
    expect(opened).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger)

    menu = openMenu()
    items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
    })
    items[0]!.dispatchEvent(shiftTab)
    expect(shiftTab.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-omni-menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    menu = openMenu()
    items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    items[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(opened).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ target: 'https://deepseek.com/docs' }))
    expect(document.activeElement).toBe(trigger)
  })

  it('dismisses on visibilitychange, coordinates with foreign plugin menus, and cleans listeners across disable and re-enable', async () => {
    const trigger = document.createElement('button')
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-coord')
    const target = document.createElement('span')
    target.className = 'ag-omni-autolink'
    target.setAttribute('data-omni-target', 'https://deepseek.com/docs')
    target.textContent = 'https://deepseek.com/docs'
    msg.appendChild(target)
    document.body.append(trigger, msg)
    const opened = vi.fn()
    ctrl = new OmniController({
      enabled: true, linkTarget: 'builtin', localeCode: 'en',
      getWorkspaceRoot: () => '/workspace', onOpenPane: opened,
    })
    trigger.focus()
    const openMenu = (): HTMLElement => {
      target.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 20, clientY: 20,
      }))
      return document.querySelector<HTMLElement>('.ag-omni-menu')!
    }
    const emitted: unknown[] = []
    const onCtxOpen = (event: Event): void => { emitted.push((event as CustomEvent<unknown>).detail) }
    window.addEventListener('ag-prism:ctx-open', onCtxOpen)
    try {
      let menu = openMenu()
      expect(emitted).toContainEqual({ source: 'omni' })

      window.dispatchEvent(new CustomEvent('ag-prism:ctx-open', { detail: { source: 'omni' } }))
      expect(menu.isConnected).toBe(true)
      window.dispatchEvent(new CustomEvent('ag-prism:ctx-open', { detail: { source: 'btw' } }))
      expect(menu.isConnected).toBe(false)
      expect(document.querySelector('.ag-omni-menu')).toBeNull()

      // Native menus remain browser-owned and never close the plugin menu.
      menu = openMenu()
      const nativeMenu = document.createElement('div')
      nativeMenu.setAttribute('role', 'menu')
      document.body.appendChild(nativeMenu)
      await Promise.resolve()
      expect(menu.isConnected).toBe(true)
      nativeMenu.remove()

      // A programmatically inserted plugin menu closes Omni even inside a wrapper portal.
      const portal = document.createElement('div')
      const foreign = document.createElement('div')
      foreign.className = 'ag-cs-diff-ctx-menu'
      portal.appendChild(foreign)
      document.body.appendChild(portal)
      await vi.waitFor(() => { expect(document.querySelector('.ag-omni-menu')).toBeNull() })
      portal.remove()

      menu = openMenu()
      document.dispatchEvent(new Event('visibilitychange'))
      expect(menu.isConnected).toBe(false)

      menu = openMenu()
      ctrl.configure({ enabled: false })
      expect(menu.isConnected).toBe(false)
      const whileDisabled = new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 20, clientY: 20,
      })
      target.dispatchEvent(whileDisabled)
      expect(whileDisabled.defaultPrevented).toBe(false)
      expect(document.querySelector('.ag-omni-menu')).toBeNull()

      ctrl.configure({ enabled: true })
      menu = openMenu()
      expect(menu.isConnected).toBe(true)
      const docRemove = vi.spyOn(document, 'removeEventListener')
      const winRemove = vi.spyOn(window, 'removeEventListener')
      ctrl.destroy()
      expect(menu.isConnected).toBe(false)
      expect(docRemove.mock.calls.some(([type]) => type === 'visibilitychange')).toBe(true)
      expect(winRemove.mock.calls.some(([type]) => type === 'ag-prism:ctx-open')).toBe(true)
      const afterDestroy = new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 20, clientY: 20,
      })
      target.dispatchEvent(afterDestroy)
      expect(afterDestroy.defaultPrevented).toBe(false)
      expect(document.querySelector('.ag-omni-menu')).toBeNull()
    } finally {
      window.removeEventListener('ag-prism:ctx-open', onCtxOpen)
    }
  })

  it('renders HTML sandbox iframe strictly WITHOUT allow-same-origin and supports markdown/csv/mermaid previews', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : (input instanceof Request ? input.url : input.href)
      if (url.startsWith('/prism-api/omni/meta')) {
        const pathVal = new URL(url, 'http://127.0.0.1').searchParams.get('path') ?? ''
        if (pathVal.endsWith('.html')) {
          return new Response(JSON.stringify({
            ok: true,
            path: pathVal,
            previewKind: 'html',
            mime: 'text/html',
            size: 32,
            textSlice: '<h1>Demo</h1>',
          }), { status: 200 })
        }
        return new Response(JSON.stringify({
          ok: true,
          path: pathVal,
          previewKind: 'csv',
          mime: 'text/csv',
          size: 20,
          textSlice: 'col1,col2\na,b',
        }), { status: 200 })
      }
      if (url.startsWith('/prism-api/omni/sandbox-init')) {
        return new Response(JSON.stringify({
          ok: true,
          sandboxUrl: '/prism-api/omni/sandbox/tok123/0123456789abcdef/page.html',
        }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    })

    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:mock-svg' })
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined })
    }

    render(<OmniSidePane enabled localeCode="en" />)

    // 1. HTML sandbox iframe security invariant
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: { target: '/workspace/page.html' },
    }))
    const iframe = await screen.findByTestId('prism-omni-sandbox-iframe')
    const sandboxAttr = iframe.getAttribute('sandbox') ?? ''
    expect(sandboxAttr).toContain('allow-scripts')
    expect(sandboxAttr).toContain('allow-forms')
    expect(sandboxAttr).toContain('allow-modals')
    expect(sandboxAttr).not.toContain('allow-same-origin')

    // 2. CSV + Raw source toggle
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: { target: '/workspace/data.csv' },
    }))
    await screen.findByTestId('prism-omni-csv')
    fireEvent.click(screen.getByTestId('prism-omni-raw-toggle'))
    expect(screen.getByTestId('prism-omni-raw-pre').textContent).toContain('col1,col2')

    // 3. Mermaid inline diagram
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: {
        target: 'mermaid://diagram',
        kindOverride: 'mermaid',
        inlineText: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        title: 'Mermaid Diagram',
      },
    }))
    await waitFor(() => { expect(screen.getByTestId('prism-omni-mermaid-img')).toBeTruthy() })

    // Markdown & URL & Error modes
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: { target: 'https://deepseek.com' },
    }))
    await screen.findByTestId('prism-omni-url-card')

    fireEvent.click(screen.getByTestId('prism-omni-close'))
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
  })

  it('supports CSS.highlights + caretPositionFromPoint hit-testing and Mermaid SVG XMLSerializer zoom', () => {
    const mockMap = new Map<string, unknown>()
    Object.defineProperty(window, 'CSS', { configurable: true, value: { highlights: mockMap } })
    Object.defineProperty(window, 'Highlight', { configurable: true, value: Set })

    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-hi')
    const textNode = document.createTextNode('Open /workspace/src/main.ts please')
    msg.appendChild(textNode)

    const mermaidWrap = document.createElement('div')
    mermaidWrap.className = 'mermaid'
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    mermaidWrap.appendChild(svg)
    document.body.append(msg, mermaidWrap)

    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: () => ({ offsetNode: textNode, offset: 10 }),
    })

    const opened: Array<{ target: string; kindOverride?: string | undefined; inlineText?: string | undefined }> = []
    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'builtin',
      localeCode: 'en',
      getWorkspaceRoot: () => '/workspace',
      onOpenPane: (detail) => { opened.push(detail) },
    })

    expect(mockMap.has('ag-omni-link')).toBe(true)
    msg.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
    expect(opened[0]?.target).toBe('/workspace/src/main.ts')

    // Mermaid right-click zoom uses XMLSerializer
    svg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
    const zoomBtn = document.querySelector<HTMLButtonElement>('.ag-omni-menu .ag-cs-ctx-menu-item')
    zoomBtn?.click()
    expect(opened[1]?.kindOverride).toBe('mermaid')
    expect(opened[1]?.inlineText).toContain('<svg')

    ctrl.destroy()
    expect(mockMap.has('ag-omni-link')).toBe(false)
    Reflect.deleteProperty(window, 'CSS')
    Reflect.deleteProperty(window, 'Highlight')
    Reflect.deleteProperty(document, 'caretPositionFromPoint')
  })

  it('validates highlighted clicks against live Range rects and refreshes hover geometry after scroll and content changes', async () => {
    const registry = new Map<string, unknown>()
    Object.defineProperty(window, 'CSS', { configurable: true, value: { highlights: registry } })
    Object.defineProperty(window, 'Highlight', { configurable: true, value: Set })
    const originalGetClientRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
    const originalRaf = Object.getOwnPropertyDescriptor(window, 'requestAnimationFrame')
    const originalCancelRaf = Object.getOwnPropertyDescriptor(window, 'cancelAnimationFrame')
    const frames = new Map<number, FrameRequestCallback>()
    let nextFrame = 0
    Object.defineProperty(window, 'requestAnimationFrame', {
      configurable: true,
      value: (callback: FrameRequestCallback): number => {
        const id = ++nextFrame
        frames.set(id, callback)
        return id
      },
    })
    Object.defineProperty(window, 'cancelAnimationFrame', {
      configurable: true,
      value: (id: number): void => { frames.delete(id) },
    })

    const rect = (left: number, right: number, top: number, bottom: number): DOMRect => ({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
      left,
      right,
      top,
      bottom,
      toJSON: () => ({}),
    })
    let clientRects: DOMRect[] = [rect(10, 40, 10, 30), rect(10, 70, 30, 50)]
    let rangeCalls = 0
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => {
        rangeCalls++
        return clientRects as unknown as DOMRectList
      },
    })

    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-range-rects')
    const text = document.createTextNode('Open /workspace/src/main.ts please')
    msg.appendChild(text)
    document.body.appendChild(msg)
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: () => {
        const start = text.data.indexOf('/workspace/src/')
        return { offsetNode: text, offset: start >= 0 ? start + 3 : 0 }
      },
    })

    const opened: string[] = []
    const flushFrame = (): void => {
      const pending = [...frames.values()]
      frames.clear()
      pending.forEach(callback => callback(16))
    }
    const move = (clientX: number, clientY: number): void => {
      msg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX, clientY }))
    }

    try {
      ctrl = new OmniController({
        enabled: true,
        linkTarget: 'builtin',
        localeCode: 'en',
        getWorkspaceRoot: () => '/workspace',
        onOpenPane: detail => { opened.push(detail.target) },
      })

      const miss = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: 20 })
      msg.dispatchEvent(miss)
      expect(miss.defaultPrevented).toBe(false)
      expect(opened).toEqual([])

      const selection = window.getSelection()!
      const selectedRange = document.createRange()
      selectedRange.selectNodeContents(msg)
      selection.removeAllRanges()
      selection.addRange(selectedRange)
      const selectedClick = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: 40 })
      msg.dispatchEvent(selectedClick)
      expect(selectedClick.defaultPrevented).toBe(false)
      expect(opened).toEqual([])
      selection.removeAllRanges()

      const wrappedHit = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: 40 })
      msg.dispatchEvent(wrappedHit)
      expect(wrappedHit.defaultPrevented).toBe(true)
      expect(opened).toEqual(['/workspace/src/main.ts'])

      const edgeHit = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 72, clientY: 40 })
      msg.dispatchEvent(edgeHit)
      expect(opened).toHaveLength(2)

      const missedMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 20 })
      msg.dispatchEvent(missedMenu)
      expect(missedMenu.defaultPrevented).toBe(false)
      expect(document.querySelector('.ag-omni-menu')).toBeNull()
      const hitMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 40 })
      msg.dispatchEvent(hitMenu)
      expect(hitMenu.defaultPrevented).toBe(true)
      expect(document.querySelector('.ag-omni-menu')).not.toBeNull()
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))

      move(20, 20)
      move(21, 20)
      move(30, 20)
      expect(frames.size).toBe(1)
      expect(msg.hasAttribute('data-ag-omni-hover-token')).toBe(false)
      flushFrame()
      expect(msg.getAttribute('data-ag-omni-hover-token')).toBe('1')
      expect(msg.style.cursor).toBe('pointer')
      expect(rangeCalls).toBeGreaterThan(0)

      clientRects = [rect(100, 150, 10, 30)]
      move(110, 20)
      expect(frames.size).toBe(1)
      window.dispatchEvent(new Event('scroll'))
      expect(frames.size).toBe(0)
      expect(msg.hasAttribute('data-ag-omni-hover-token')).toBe(false)
      expect(msg.style.cursor).toBe('')

      move(20, 20)
      flushFrame()
      expect(msg.hasAttribute('data-ag-omni-hover-token')).toBe(false)
      move(110, 20)
      flushFrame()
      expect(msg.getAttribute('data-ag-omni-hover-token')).toBe('1')

      const callsBeforeMutation = rangeCalls
      text.data = 'Open /workspace/src/other.ts please'
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(msg.hasAttribute('data-ag-omni-hover-token')).toBe(false)
      clientRects = [rect(10, 80, 10, 30)]
      move(110, 20)
      flushFrame()
      expect(msg.hasAttribute('data-ag-omni-hover-token')).toBe(false)
      expect(rangeCalls).toBeGreaterThan(callsBeforeMutation)
      move(20, 20)
      flushFrame()
      expect(msg.getAttribute('data-ag-omni-hover-token')).toBe('1')

      const updated = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })
      msg.dispatchEvent(updated)
      expect(opened.at(-1)).toBe('/workspace/src/other.ts')
    } finally {
      ctrl?.destroy()
      ctrl = null
      if (originalGetClientRects) {
        Object.defineProperty(Range.prototype, 'getClientRects', originalGetClientRects)
      } else {
        Reflect.deleteProperty(Range.prototype, 'getClientRects')
      }
      if (originalRaf) {
        Object.defineProperty(window, 'requestAnimationFrame', originalRaf)
      } else {
        Reflect.deleteProperty(window, 'requestAnimationFrame')
      }
      if (originalCancelRaf) {
        Object.defineProperty(window, 'cancelAnimationFrame', originalCancelRaf)
      } else {
        Reflect.deleteProperty(window, 'cancelAnimationFrame')
      }
      Reflect.deleteProperty(document, 'caretPositionFromPoint')
      Reflect.deleteProperty(window, 'CSS')
      Reflect.deleteProperty(window, 'Highlight')
    }
  })

  it('covers OmniController menu actions, caretRangeFromPoint, external mode inversion, and OmniSidePane remaining modes', async () => {
    vi.useFakeTimers()
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('nope')) },
    })

    const anchor = document.createElement('a')
    anchor.href = 'https://deepseek.com/guide'
    anchor.textContent = 'Guide'
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm-ext')
    msg.appendChild(anchor)
    const msg2 = document.createElement('div')
    msg2.setAttribute('data-message-id', 'm-range')
    const tNode = document.createTextNode('Check /workspace/readme.md end')
    msg2.appendChild(tNode)
    const mermaidWrap = document.createElement('div')
    mermaidWrap.className = 'mermaid'
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    mermaidWrap.appendChild(svg)
    document.body.append(msg, msg2, mermaidWrap)

    const fakeRange = { startContainer: tNode, startOffset: 8 } as unknown as Range
    Object.defineProperty(document, 'caretRangeFromPoint', {
      configurable: true,
      value: () => fakeRange,
    })

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('blocked'))
    const omniEvents: string[] = []
    const onOmniOpen = (ev: Event): void => {
      const tgt = (ev as CustomEvent<{ target?: string } | null>).detail?.target
      if (tgt) omniEvents.push(tgt)
    }
    window.addEventListener('dsh:prism:omni-open', onOmniOpen)

    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'external',
      localeCode: 'en',
      getWorkspaceRoot: () => '/workspace',
    })

    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    expect(omniEvents).toContain('https://deepseek.com/guide')
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await Promise.resolve()
    expect(fetchSpy).toHaveBeenCalled()

    // Right-click autolink target + caretRangeFromPoint with CSS.highlights
    const autoSpan = msg2.querySelector<HTMLElement>('.ag-omni-autolink')!
    autoSpan.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
    const openMenu = document.querySelector<HTMLElement>('.ag-omni-menu')!
    openMenu.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    const menuBtns = openMenu.querySelectorAll<HTMLButtonElement>('.ag-cs-ctx-menu-item')
    menuBtns[1]?.click()
    autoSpan.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
    document.querySelectorAll<HTMLButtonElement>('.ag-omni-menu .ag-cs-ctx-menu-item')[2]?.click()
    autoSpan.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
    document.querySelectorAll<HTMLButtonElement>('.ag-omni-menu .ag-cs-ctx-menu-item')[3]?.click()
    autoSpan.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    autoSpan.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))

    svg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
    document.querySelector<HTMLButtonElement>('.ag-omni-menu .ag-cs-ctx-menu-item')?.click()
    expect(omniEvents).toContain('mermaid://diagram')

    const added = document.createElement('div')
    added.setAttribute('data-message-id', 'm-mut')
    added.textContent = 'Added /workspace/new.ts'
    document.body.appendChild(added)
    await vi.advanceTimersByTimeAsync(70)

    // Also exercise caretRangeFromPoint when CSS.highlights is active
    ctrl.destroy()
    Object.defineProperty(window, 'CSS', { configurable: true, value: { highlights: new Map() } })
    Object.defineProperty(window, 'Highlight', {
      configurable: true,
      value: Set,
    })
    const msgRange = document.createElement('div')
    msgRange.setAttribute('data-message-id', 'm-r2')
    const rNode = document.createTextNode('Open /workspace/readme.md now')
    msgRange.appendChild(rNode)
    document.body.appendChild(msgRange)
    Object.defineProperty(document, 'caretRangeFromPoint', {
      configurable: true,
      value: () => ({ startContainer: rNode, startOffset: 8 } as unknown as Range),
    })
    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'builtin',
      localeCode: 'en',
      getWorkspaceRoot: () => '/workspace',
    })
    msgRange.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }))
    expect(omniEvents).toContain('/workspace/readme.md')

    // Edge cases: non-matching click, null caret, anchor non-link, innerWidth=0 menu clamping, configure({})
    ctrl.configure({})
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 0 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 0 })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    msgRange.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }))
    const badAnchor = document.createElement('a')
    badAnchor.setAttribute('href', 'ftp://unsafe.local/x')
    msgRange.appendChild(badAnchor)
    badAnchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    Object.defineProperty(document, 'caretRangeFromPoint', { configurable: true, value: () => null })
    msgRange.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }))

    // Cover caretPositionFromPoint null (no caretRangeFromPoint) & out-of-range offset, Text node targets,
    // editable contextmenu skip, closed-menu pointerdown, detached autolink span, empty autolink text, scanDocument off
    Reflect.deleteProperty(document, 'caretRangeFromPoint')
    Object.defineProperty(document, 'caretPositionFromPoint', { configurable: true, value: () => null })
    msgRange.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }))
    const rangeText = msgRange.firstChild as Text
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: () => ({ offsetNode: rangeText, offset: 0 }),
    })
    msgRange.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }))
    Reflect.deleteProperty(document, 'caretPositionFromPoint')

    const editBox = document.createElement('textarea')
    const emptyAutolink = document.createElement('span')
    emptyAutolink.className = 'ag-omni-autolink'
    emptyAutolink.textContent = '   '
    const textAutolink = document.createElement('span')
    textAutolink.className = 'ag-omni-autolink'
    textAutolink.textContent = '/repo/from-text.ts'
    const rawTxt = document.createTextNode('plain text')
    msgRange.append(editBox, emptyAutolink, textAutolink, rawTxt)
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) // menuEl is null
    rawTxt.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    rawTxt.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    editBox.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    emptyAutolink.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    textAutolink.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 500, clientY: 500 }))
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))

    // Mermaid menu with innerWidth = 0
    const mermaidWrap2 = document.createElement('div')
    mermaidWrap2.className = 'mermaid'
    const svgEl2 = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    mermaidWrap2.appendChild(svgEl2)
    document.body.appendChild(mermaidWrap2)
    svgEl2.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 500, clientY: 500 }))
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))

    // Detached fallback span before destroy
    ctrl.destroy()
    Reflect.deleteProperty(window, 'CSS')
    Reflect.deleteProperty(window, 'Highlight')
    const detachScope = document.createElement('div')
    detachScope.setAttribute('data-message-id', 'm-detach')
    detachScope.textContent = 'Check /workspace/detach.ts'
    document.body.appendChild(detachScope)
    ctrl.configure({ enabled: true })
    const detachedSpan = detachScope.querySelector('.ag-omni-autolink')
    detachedSpan?.remove()

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })

    window.removeEventListener('dsh:prism:omni-open', onOmniOpen)
    ctrl.configure({ enabled: false })
    ctrl.scanDocument() // enabled === false
    Reflect.deleteProperty(window, 'CSS')
    Reflect.deleteProperty(window, 'Highlight')
    Reflect.deleteProperty(document, 'caretRangeFromPoint')
    vi.useRealTimers()
  })

  it('renders OmniSidePane markdown, text, image, video, audio, pdf, and error states cleanly', async () => {
    let mode = 'md'
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : (input instanceof Request ? input.url : input.href)
      if (url.startsWith('/prism-api/omni/rpc')) {
        if (mode === 'err-throw') return Promise.reject(new Error('rpc err'))
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      if (mode === 'err-json') {
        return new Response(JSON.stringify({ ok: false, error: 'Denied file' }), { status: 200 })
      }
      if (mode === 'err-no-msg') {
        return new Response(JSON.stringify({ ok: false }), { status: 200 })
      }
      if (mode === 'err-throw') {
        throw new Error('Network error')
      }
      if (mode === 'err-str') {
        throw 'string error'
      }
      if (mode === 'md') {
        return new Response(JSON.stringify({ ok: true, kind: 'text', resolvedPath: '/repo/README.md', text: '# Title\nBody', size: 12 }), { status: 200 })
      }
      if (mode === 'md-empty') {
        return new Response(JSON.stringify({ ok: true, kind: 'markdown', resolvedPath: '/repo/empty.md', size: 0 }), { status: 200 })
      }
      if (mode === 'table') {
        return new Response(JSON.stringify({ ok: true, kind: 'table', path: '/repo/data.tsv', textSlice: 'a,b\n1,2', size: 7 }), { status: 200 })
      }
      if (mode === 'text-empty') {
        return new Response(JSON.stringify({ ok: true, size: 0 }), { status: 200 })
      }
      if (mode === 'svg') {
        return new Response(JSON.stringify({ ok: true, previewKind: 'svg', path: '/repo/logo.svg', size: 10 }), { status: 200 })
      }
      if (mode === 'font') {
        return new Response(JSON.stringify({ ok: true, kind: 'font', resolvedPath: '/repo/font.woff2', textSlice: 'bin', size: 10 }), { status: 200 })
      }
      if (mode === 'binary') {
        return new Response(JSON.stringify({ ok: true, previewKind: 'binary', path: '/repo/blob.bin', size: 10 }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, kind: mode, resolvedPath: `/repo/file.${mode}`, size: 10 }), { status: 200 })
    })

    const { rerender, unmount } = render(<OmniSidePane enabled localeCode="en" />)
    // Empty detail ignored
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open'))
    for (const [nextMode, target] of [
      ['md', '/repo/README.md'],
      ['table', '/repo/data.tsv'],
      ['svg', '/repo/logo.svg'],
      ['font', '/repo/font.woff2'],
      ['binary', '/repo/blob.bin'],
      ['text-empty', '/repo/empty.txt'],
      ['video', '/repo/clip.mp4'],
      ['audio', '/repo/snd.mp3'],
      ['pdf', '/repo/doc.pdf'],
      ['err-json', '/repo/denied.txt'],
      ['err-no-msg', '/repo/denied2.txt'],
      ['err-throw', '/repo/boom.txt'],
      ['err-str', '/repo/boom2.txt'],
    ] as const) {
      mode = nextMode
      window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target } }))
      if (nextMode === 'md') await screen.findByTestId('prism-omni-markdown')
      else if (nextMode === 'table') await screen.findByTestId('prism-omni-csv')
      else if (nextMode === 'font') {
        await screen.findByTestId('prism-omni-font-waterfall')
        const sampleInput = screen.getByPlaceholderText('Preview font sample text...')
        fireEvent.change(sampleInput, { target: { value: 'DeepSeek Mono' } })
        fireEvent.change(sampleInput, { target: { value: '' } })
        fireEvent.click(screen.getByTestId('prism-omni-font-ligatures'))
      } else if (nextMode === 'binary' || nextMode === 'text-empty') await screen.findByTestId('prism-omni-text-pre')
      else if (nextMode.startsWith('err')) await screen.findByTestId('prism-omni-error')
      else await waitFor(() => { expect(screen.getByTestId('prism-omni-side-pane')).toBeTruthy() })
    }

    // URL card external button (including rejected RPC catch) & Copy path button
    mode = 'err-throw'
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: 'https://deepseek.com' } }))
    const card = await screen.findByTestId('prism-omni-url-card')
    card.querySelector('button')?.click()
    screen.getByText('Copy Path').click()

    // Mermaid without title fallback + Markdown empty + raw empty
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: { target: 'mermaid://no-title', kindOverride: 'mermaid', inlineText: '<svg />' },
    }))
    await screen.findByTestId('prism-omni-mermaid-img')
    mode = 'md-empty'
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: '/repo/empty.md' } }))
    await screen.findByTestId('prism-omni-markdown')
    fireEvent.click(screen.getByTestId('prism-omni-raw-toggle'))
    expect(screen.getByTestId('prism-omni-raw-pre')).toBeTruthy()

    // Unmount/close mid-fetch, mid-sandbox-init, and mid-reject cover cancelled checks in all async branches
    let resolveMeta!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((r) => { resolveMeta = r }))
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: '/repo/hang-ok.txt' } }))
    await waitFor(() => { expect(typeof resolveMeta).toBe('function') })
    fireEvent.click(screen.getByTestId('prism-omni-close'))
    resolveMeta(new Response(JSON.stringify({ ok: true, kind: 'text', size: 1 }), { status: 200 }))
    await new Promise(r => setTimeout(r, 20))

    let resolveSb!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, kind: 'html', size: 5 }), { status: 200 }))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveSb = r }))
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: '/repo/hang.html' } }))
    await waitFor(() => { expect(typeof resolveSb).toBe('function') })
    fireEvent.click(screen.getByTestId('prism-omni-close'))
    resolveSb(new Response(JSON.stringify({ ok: true, sandboxUrl: '/x' }), { status: 200 }))
    await new Promise(r => setTimeout(r, 30))

    let rejectFetch!: (e: Error) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((_, rej) => { rejectFetch = rej }))
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: '/repo/hang-err.txt' } }))
    await waitFor(() => { expect(typeof rejectFetch).toBe('function') })
    rerender(<OmniSidePane enabled={false} localeCode="en" />)
    rejectFetch(new Error('late err'))
    await new Promise(r => setTimeout(r, 30))
    expect(screen.queryByTestId('prism-omni-side-pane')).toBeNull()
    unmount()
  })

  it('ignores late sandbox-init or fetch rejection after unmount', async () => {
    let resolveSb!: (r: Response) => void
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, kind: 'html', size: 5 }), { status: 200 }))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveSb = r }))
    const view1 = render(<OmniSidePane enabled localeCode="en" />)
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: '/repo/unmount.html' } }))
    await waitFor(() => { expect(typeof resolveSb).toBe('function') })
    view1.unmount()
    resolveSb(new Response(JSON.stringify({ sandboxUrl: '/prism-api/omni/sandbox/tok/m/index.html' }), { status: 200 }))
    await new Promise(r => setTimeout(r, 30))

    let rejectMeta!: (e: Error) => void
    fetchSpy.mockImplementationOnce(() => new Promise<Response>((_, rej) => { rejectMeta = rej }))
    const view2 = render(<OmniSidePane enabled localeCode="en" />)
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: '/repo/unmount-err.txt' } }))
    await waitFor(() => { expect(typeof rejectMeta).toBe('function') })
    view2.unmount()
    rejectMeta(new Error('aborted after unmount'))
    await new Promise(r => setTimeout(r, 30))
  })

  it('scans DSH [data-chat-flow]/[data-assistant-markdown]/[data-user-bubble] for localhost, C:/, and relative paths', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const flow = document.createElement('div')
    flow.setAttribute('data-chat-flow', '')
    const md = document.createElement('div')
    md.setAttribute('data-assistant-markdown', '')
    md.textContent = 'Check localhost:5173/app and C:/repo/main.ts and ./src/utils/helper.ts:12'
    const bubble = document.createElement('div')
    bubble.setAttribute('data-user-bubble', '')
    bubble.textContent = 'Also look at packages/app/index.ts'
    flow.append(md, bubble)
    document.body.appendChild(flow)

    const opened: Array<{ target: string }> = []
    ctrl = new OmniController({
      enabled: true,
      linkTarget: 'builtin',
      localeCode: 'en',
      getWorkspaceRoot: () => 'C:\\work\\',
      onOpenPane: (d) => { opened.push(d) },
    })

    const autolinks = Array.from(document.querySelectorAll<HTMLElement>('.ag-omni-autolink'))
    const texts = autolinks.map(el => el.getAttribute('data-omni-target'))
    expect(texts).toContain('localhost:5173/app')
    expect(texts).toContain('C:/repo/main.ts')
    expect(texts).toContain('./src/utils/helper.ts:12')
    expect(texts).toContain('packages/app/index.ts')

    // Clicking localhost normalizes to http://; clicking relative path resolves against Windows workspaceRoot
    autolinks.find(el => el.getAttribute('data-omni-target') === 'localhost:5173/app')?.click()
    autolinks.find(el => el.getAttribute('data-omni-target') === 'packages/app/index.ts')?.click()
    autolinks.find(el => el.getAttribute('data-omni-target') === 'C:/repo/main.ts')?.click()
    expect(opened[0]?.target).toBe('http://localhost:5173/app')
    expect(opened[1]?.target).toBe('C:\\work\\packages\\app\\index.ts')
    expect(opened[2]?.target).toBe('C:/repo/main.ts')

    // Undefined workspaceRoot preserves relative path, and POSIX workspaceRoot joins with '/'
    ctrl.configure({ getWorkspaceRoot: () => undefined })
    autolinks.find(el => el.getAttribute('data-omni-target') === 'packages/app/index.ts')?.click()
    expect(opened[3]?.target).toBe('packages/app/index.ts')

    ctrl.configure({ getWorkspaceRoot: () => '/posix/root/' })
    autolinks.find(el => el.getAttribute('data-omni-target') === 'packages/app/index.ts')?.click()
    expect(opened[4]?.target).toBe('/posix/root/packages/app/index.ts')

    // OmniSidePane resolves relative target with Windows and POSIX workspaceRoot before /meta call
    render(<OmniSidePane enabled localeCode="en" />)
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: { target: './src/app.ts', workspaceRoot: 'C:\\work\\' },
    }))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining(encodeURIComponent('C:\\work\\src\\app.ts')),
        expect.anything(),
      )
    })
    window.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: { target: './src/posix.ts', workspaceRoot: '/posix/root/' },
    }))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining(encodeURIComponent('/posix/root/src/posix.ts')),
        expect.anything(),
      )
    })
  })
})
