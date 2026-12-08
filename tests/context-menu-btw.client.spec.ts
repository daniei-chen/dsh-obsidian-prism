// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ContextMenuBtwController } from '../src/theme/client/runtime/context-menu-btw.ts'

describe('ContextMenuBtwController', () => {
  let activeSession = true
  let ctrl: ContextMenuBtwController | null = null

  beforeEach(() => {
    activeSession = true
    document.body.replaceChildren()
  })

  afterEach(() => {
    ctrl?.destroy()
    ctrl = null
    vi.restoreAllMocks()
  })

  it('offers only commands from the current native catalog and rechecks before inserting a stale row', () => {
    const available = new Set(['plan', 'compact'])
    const message = document.createElement('div')
    message.setAttribute('data-message-id', 'native-command-check')
    message.textContent = 'Selected native content'
    const composer = document.createElement('textarea')
    document.body.append(message, composer)
    ctrl = new ContextMenuBtwController({
      enabled: true, localeCode: 'en', hasActiveSession: () => activeSession,
      hasCommand: name => available.has(name),
    })

    message.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect([...document.querySelectorAll('[data-prism-ctx-action]')].map(item => item.getAttribute('data-prism-ctx-action')))
      .toEqual(['copy', 'plan', 'compact'])
    available.delete('plan')
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="plan"]')?.click()
    expect(composer.value).toBe('')
    expect(document.querySelector('[data-testid="prism-ctx-toast"]')?.textContent).toBe('This command is unavailable in the current session')

    available.add('btw')
    message.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('[data-prism-ctx-action="btw"]')).not.toBeNull()
  })

  it('has zero footprint when disabled and preserves Shift+Right-Click native menu', () => {
    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm1')
    msg.textContent = 'Hello world'
    document.body.appendChild(msg)

    ctrl = new ContextMenuBtwController({
      enabled: false,
      localeCode: 'en',
      hasActiveSession: () => activeSession,
    })

    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    ctrl.configure({ enabled: true, localeCode: 'zh-CN' })
    const shiftEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, shiftKey: true })
    msg.dispatchEvent(shiftEv)
    expect(shiftEv.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
  })

  it('inserts /btw, /plan, /compact, /learn, /grill-me, copies text, and guards missing session/selection', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm2')
    msg.textContent = 'Check line 42'
    const composer = document.createElement('textarea')
    composer.setAttribute('data-testid', 'composer-input')
    document.body.append(msg, composer)

    let lastEventText = ''
    composer.addEventListener('dsh:prism:apply-draft', (ev: Event) => {
      lastEventText = (ev as CustomEvent<{ text: string }>).detail.text
    })

    ctrl = new ContextMenuBtwController({
      enabled: true,
      localeCode: 'en',
      hasActiveSession: () => activeSession,
    })

    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'line 42',
    } as unknown as Selection)

    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 60 }))
    const btwBtn = document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="btw"]')
    expect(btwBtn).not.toBeNull()
    btwBtn?.click()
    expect(lastEventText).toContain('/btw > line 42')
    expect(composer.value).toContain('/btw > line 42')

    // Unsent-draft guard prevents overwriting non-empty composer and shows localized toast
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="plan"]')?.click()
    expect(composer.value).toContain('/btw > line 42')
    expect(document.querySelector('.ag-cs-ctx-toast')?.textContent).toContain('Draft in composer')

    composer.value = ''
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="plan"]')?.click()
    expect(composer.value).toContain('/plan > line 42')

    composer.value = ''
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="compact"]')?.click()
    expect(composer.value).toBe('/compact')

    composer.value = ''
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="learn"]')?.click()
    expect(composer.value).toBe('/learn')

    composer.value = ''
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="grill-me"]')?.click()
    expect(composer.value).toBe('/grill-me')
    composer.value = ''

    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="copy"]')?.click()
    expect(writeText).toHaveBeenCalledWith('line 42')

    // Missing active session guard -> toast
    activeSession = false
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="compact"]')?.click()
    expect(document.querySelector('.ag-cs-ctx-toast')).not.toBeNull()

    // Empty selection guard -> toast
    activeSession = true
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => '' } as unknown as Selection)
    msg.textContent = '   '
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="btw"]')?.click()
    expect(document.querySelector('.ag-cs-ctx-toast')).not.toBeNull()

    // Escape closes menu
    msg.textContent = 'Back'
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    // Outside pointerdown, scroll, and blur close menu; specialized & editable targets are ignored
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    window.dispatchEvent(new Event('blur'))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    composer.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    msg.appendChild(editable)
    editable.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    // Non-Element / .ag-omni-menu / outside message / inside menu pointerdown / scroll / empty copy / clipboard error / toast timer
    vi.useFakeTimers()
    document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    const textChild = document.createTextNode('leaf')
    msg.appendChild(textChild)
    textChild.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))

    const omniMenu = document.createElement('div')
    omniMenu.className = 'ag-omni-menu'
    const omniChild = document.createElement('span')
    omniMenu.appendChild(omniChild)
    msg.appendChild(omniMenu)
    omniChild.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    const outsideDiv = document.createElement('div')
    document.body.appendChild(outsideDiv)
    outsideDiv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    // No window selection -> reads message text fallback, inside-menu pointerdown keeps menu open, scroll closes menu
    vi.spyOn(window, 'getSelection').mockReturnValue(null)
    msg.textContent = 'Msg fallback text'
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    const openMenu = document.querySelector<HTMLElement>('.ag-cs-ctx-menu')
    expect(openMenu).not.toBeNull()
    openMenu?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    document.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()

    // Clipboard error swallowed cleanly + empty selection copy shows toast and auto-clears after 2600ms
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    msg.textContent = 'Copy fails'
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="copy"]')?.click()

    // Pointerdown when closed, non-Escape key, configure({}), non-[data-message-id] variant container, innerWidth=0
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    ctrl?.configure({})
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 0 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 0 })
    const msgList = document.createElement('div')
    msgList.setAttribute('data-testid', 'message-list')
    document.body.appendChild(msgList)
    msgList.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="copy"]')?.click()

    msg.textContent = '   '
    msg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="copy"]')?.click()
    expect(document.querySelector('.ag-cs-ctx-toast')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(2700)
    expect(document.querySelector('.ag-cs-ctx-toast')).toBeNull()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
    vi.useRealTimers()
  })

  it('targets live DSH conversation DOM ([data-chat-flow], [data-assistant-markdown], [data-user-bubble]) and guards composer draft', () => {
    const flow = document.createElement('div')
    flow.setAttribute('data-chat-flow', '')
    const userRow = document.createElement('div')
    userRow.setAttribute('data-user-message', '')
    const bubble = document.createElement('div')
    bubble.setAttribute('data-user-bubble', '')
    bubble.textContent = 'User question in bubble'
    userRow.appendChild(bubble)
    const assistantMd = document.createElement('div')
    assistantMd.setAttribute('data-assistant-markdown', '')
    assistantMd.textContent = 'Assistant response body'
    flow.append(userRow, assistantMd)

    const composerRoot = document.createElement('div')
    composerRoot.setAttribute('data-composer-root', '')
    const composerCard = document.createElement('div')
    composerCard.setAttribute('data-composer-card', '')
    const dshTextarea = document.createElement('textarea')
    composerCard.appendChild(dshTextarea)
    composerRoot.appendChild(composerCard)
    document.body.append(flow, composerRoot)

    vi.spyOn(window, 'getSelection').mockReturnValue(null)
    ctrl = new ContextMenuBtwController({
      enabled: true,
      localeCode: 'zh-CN',
      hasActiveSession: () => true,
    })

    assistantMd.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="btw"]')?.click()
    expect(dshTextarea.value).toContain('/btw > Assistant response body')

    // Non-empty draft blocks overwrite and displays localized toast
    bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="compact"]')?.click()
    expect(dshTextarea.value).toContain('/btw > Assistant response body')
    expect(document.querySelector('.ag-cs-ctx-toast')?.textContent).toContain('草稿')

    // Draft indicator attribute also blocks even if textarea value is empty
    dshTextarea.value = ''
    composerCard.setAttribute('data-has-draft', 'true')
    bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="btw"]')?.click()
    expect(dshTextarea.value).toBe('')

    // Missing composer element hits composer?.value optional branch cleanly
    composerCard.removeAttribute('data-has-draft')
    composerRoot.remove()
    bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    document.querySelector<HTMLButtonElement>('[data-prism-ctx-action="compact"]')?.click()
  })
})
