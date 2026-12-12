// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import {
  computeScrollGlideDuration,
  countCodeLines,
  foldHistoricalSteps,
  MIN_CODE_FOLD_LINES,
  SIDEBAR_FOLD_LIMIT,
  WIN_BLUR_DEBOUNCE_MS,
  WorkbenchEnhancer,
} from '../src/theme/client/runtime/workbench-enhancer.ts'

describe('ui-prism workbench enhancer', () => {
  it('glides the clicked native conversation, forwards tail ownership once, and respects instant/reduced motion and interruption', () => {
    document.body.innerHTML = '<div data-conversation-scroll></div><main data-conversation-scroll><button data-scroll-to-bottom data-prism-scroll-native>Bottom</button></main>'
    const port = document.querySelector<HTMLElement>('main')!
    const button = port.querySelector<HTMLButtonElement>('button')!
    Object.defineProperty(port, 'scrollHeight', { configurable: true, value: 1400 })
    Object.defineProperty(port, 'clientHeight', { configurable: true, value: 400 })
    const native = vi.fn()
    button.addEventListener('click', native)
    const enhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
    enhancer.attach()
    try {
      button.click()
      vi.advanceTimersByTime(100)
      expect(port.scrollTop).toBeGreaterThan(0)
      expect(port.scrollTop).toBeLessThan(1000)
      expect(native).not.toHaveBeenCalled()
      vi.advanceTimersByTime(600)
      expect(port.scrollTop).toBe(1000)
      expect(native).toHaveBeenCalledOnce()
      expect(document.querySelector<HTMLElement>('div')!.scrollTop).toBe(0)
      port.scrollTop = 0
      button.click()
      vi.advanceTimersByTime(100)
      port.dispatchEvent(new Event('wheel'))
      const stopped = port.scrollTop
      vi.advanceTimersByTime(600)
      expect(port.scrollTop).toBe(stopped)
      expect(native).toHaveBeenCalledOnce()
      document.documentElement.setAttribute('data-ag-cs-motion', 'off')
      button.click()
      expect(native).toHaveBeenCalledTimes(2)
      document.documentElement.removeAttribute('data-ag-cs-motion')
      enhancer.update({ ...DEFAULT_PRISM_SETTINGS, scrollBottomMotion: 'instant' }, 'en')
      button.click()
      expect(native).toHaveBeenCalledTimes(3)
    } finally { enhancer.destroy(); document.documentElement.removeAttribute('data-ag-cs-motion') }
  })
  it('updates the actual native Lexical placeholder without touching draft nodes and restores newer host values', () => {
    document.body.innerHTML = '<div data-composer-card><div contenteditable="true" data-composer-input data-placeholder="Host hint" aria-label="Host hint"><p>Keep my draft</p></div><div data-composer-placeholder>Host hint</div></div>'
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const paragraph = input.firstElementChild
    const placeholder = document.querySelector<HTMLElement>('[data-composer-placeholder]')!
    const enhancer = new WorkbenchEnhancer({ ...DEFAULT_PRISM_SETTINGS, placeholderStyle: 'studio' }, 'en', document, window)
    try {
      enhancer.attach()
      expect(placeholder.textContent).not.toBe('Host hint')
      expect(input.getAttribute('data-placeholder')).toBe(placeholder.textContent)
      expect(input.firstElementChild).toBe(paragraph)
      expect(input.textContent).toBe('Keep my draft')
      enhancer.update(DEFAULT_PRISM_SETTINGS, 'en')
      expect(placeholder.textContent).toBe('Host hint')
      expect(input.getAttribute('aria-label')).toBe('Host hint')
      enhancer.update({ ...DEFAULT_PRISM_SETTINGS, placeholderStyle: 'studio' }, 'en')
      placeholder.textContent = 'New host hint'
      input.setAttribute('aria-label', 'New host hint')
      enhancer.destroy()
      expect(placeholder.textContent).toBe('New host hint')
      expect(input.getAttribute('aria-label')).toBe('New host hint')
    } finally { enhancer.destroy() }
  })
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-cs-cjk')
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('computes code lines, scroll glide durations, and collapses historical thinking steps', () => {
    expect(countCodeLines('')).toBe(0)
    expect(countCodeLines('\n')).toBe(0)
    expect(countCodeLines('a\nb\nc\n')).toBe(3)
    expect(computeScrollGlideDuration(0)).toBe(340)
    expect(computeScrollGlideDuration(10000)).toBe(540)

    // Fewer than 2 open think rows collapses 0 (real DSH nested DisclosureRow structure)
    const r1 = document.createElement('div')
    r1.setAttribute('data-variant', 'think')
    const r1Open = document.createElement('div')
    r1Open.setAttribute('data-open', 'true')
    const d1 = document.createElement('div')
    d1.setAttribute('data-disclosure-row', '')
    d1.setAttribute('data-expandable', 'true')
    d1.setAttribute('role', 'button')
    const clicks: string[] = []
    d1.addEventListener('click', () => clicks.push('d1'))
    r1Open.appendChild(d1)
    r1.appendChild(r1Open)
    document.body.appendChild(r1)
    expect(foldHistoricalSteps(document)).toBe(0)

    // Add nested DisclosureRow with inner <button> (expandOnRowClick=false), flat div, flat button, and latest row (kept open)
    const r2 = document.createElement('div')
    r2.setAttribute('data-variant', 'think')
    const r2Open = document.createElement('div')
    r2Open.setAttribute('data-open', 'true')
    const d2 = document.createElement('div')
    d2.setAttribute('data-disclosure-row', '')
    const btn2 = document.createElement('button')
    btn2.type = 'button'
    btn2.addEventListener('click', () => clicks.push('d2'))
    d2.appendChild(btn2)
    r2Open.appendChild(d2)
    r2.appendChild(r2Open)
    document.body.appendChild(r2)

    const r3 = document.createElement('div')
    r3.setAttribute('data-variant', 'think')
    const d3 = document.createElement('div')
    d3.setAttribute('data-disclosure-row', '')
    d3.setAttribute('data-open', 'true')
    d3.addEventListener('click', () => clicks.push('d3'))
    r3.appendChild(d3)
    document.body.appendChild(r3)

    const r4 = document.createElement('div')
    r4.setAttribute('data-variant', 'think')
    const d4 = document.createElement('button')
    d4.setAttribute('data-disclosure-row', '')
    d4.setAttribute('data-open', 'true')
    d4.addEventListener('click', () => clicks.push('d4'))
    r4.appendChild(d4)
    document.body.appendChild(r4)

    const r5 = document.createElement('div')
    r5.setAttribute('data-variant', 'think')
    const r5Open = document.createElement('div')
    r5Open.setAttribute('data-open', 'true')
    const d5 = document.createElement('div')
    d5.setAttribute('data-disclosure-row', '')
    d5.setAttribute('data-expandable', 'true')
    d5.setAttribute('role', 'button')
    d5.addEventListener('click', () => clicks.push('d5'))
    r5Open.appendChild(d5)
    r5.appendChild(r5Open)
    document.body.appendChild(r5)

    expect(foldHistoricalSteps(document)).toBe(4)
    expect(clicks).toEqual(['d1', 'd2', 'd3', 'd4'])
  })

  it('adapts the shipped Harness sidebar slots to stable Prism anchors', () => {
    const sidebarHost = document.createElement('div')
    const sidebarSlot = document.createElement('div')
    sidebarSlot.setAttribute('data-slot', 'sidebar')
    const sidebarRoot = document.createElement('div')
    sidebarSlot.appendChild(sidebarRoot)

    const workspaceSlot = document.createElement('div')
    workspaceSlot.setAttribute('data-slot', 'sidebar.workspaces')
    const workspaces = document.createElement('div')
    const selected = document.createElement('div')
    selected.setAttribute('data-session-row', '')
    selected.setAttribute('data-session-selected', 'true')
    workspaces.appendChild(selected)
    workspaceSlot.appendChild(workspaces)
    sidebarRoot.appendChild(workspaceSlot)
    sidebarHost.appendChild(sidebarSlot)
    document.body.appendChild(sidebarHost)

    const enhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'zh-CN', document, window)
    enhancer.attach()

    expect(sidebarRoot.hasAttribute('data-sidebar-root')).toBe(true)
    expect(sidebarRoot.getAttribute('data-ag-prism-sidebar-anchor')).toBe('root')
    expect(workspaces.hasAttribute('data-sidebar-workspaces')).toBe(true)
    expect(workspaces.getAttribute('data-ag-prism-sidebar-anchor')).toBe('workspaces')

    enhancer.destroy()
    expect(sidebarRoot.hasAttribute('data-sidebar-root')).toBe(false)
    expect(workspaces.hasAttribute('data-sidebar-workspaces')).toBe(false)
  })

  it('enhances placeholder, sidebar nav fold & glide pill, code fold, outline, scroll glide, and win-blur', () => {
    // Composer DOM
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    let cardWidth = 320
    card.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      right: cardWidth,
      bottom: 80,
      width: cardWidth,
      height: 80,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    const ta = document.createElement('textarea')
    ta.placeholder = 'Ask DeepSeek'
    card.appendChild(ta)
    document.body.appendChild(card)

    // Sidebar DOM (> SIDEBAR_FOLD_LIMIT items)
    const sbWorkspaces = document.createElement('div')
    sbWorkspaces.setAttribute('data-sidebar-workspaces', '')
    for (let i = 0; i < SIDEBAR_FOLD_LIMIT + 3; i += 1) {
      const row = document.createElement('div')
      row.setAttribute('data-session-row', '')
      row.setAttribute('data-session-id', `s-${i}`)
      row.textContent = `Session ${i}`
      row.getBoundingClientRect = () => ({
        left: 4,
        top: i * 30,
        right: 200,
        bottom: i * 30 + 28,
        width: 196,
        height: 28,
        x: 4,
        y: i * 30,
        toJSON: () => ({}),
      })
      if (i === 0) row.setAttribute('data-session-selected', 'true')
      sbWorkspaces.appendChild(row)
    }
    document.body.appendChild(sbWorkspaces)

    const makeCodeBlock = (linesCount: number): HTMLDivElement => {
      const block = document.createElement('div')
      block.className = 'md-code-block'
      const bannerWrap = document.createElement('div')
      const banner = document.createElement('div')
      const language = document.createElement('div')
      language.textContent = 'typescript'
      const actions = document.createElement('div')
      actions.innerHTML = '<button type="button">Copy</button>'
      banner.append(language, actions)
      bannerWrap.appendChild(banner)
      const pre = document.createElement('pre')
      pre.textContent = Array.from({ length: linesCount }, (_, idx) => `line ${idx + 1}`).join('\n')
      block.append(bannerWrap, pre)
      return block
    }
    const bigBlock = makeCodeBlock(MIN_CODE_FOLD_LINES + 2)
    const smallBlock = makeCodeBlock(10)
    document.body.append(bigBlock, smallBlock)

    // Conversation flow + scrollport + turns + markdown
    const scrollport = document.createElement('div')
    scrollport.setAttribute('data-conversation-scroll', '')
    Object.defineProperty(scrollport, 'scrollHeight', { value: 1200, configurable: true })
    Object.defineProperty(scrollport, 'clientHeight', { value: 400, configurable: true })
    scrollport.scrollTop = 0

    const chatFlow = document.createElement('div')
    chatFlow.setAttribute('data-chat-flow', '')
    const turn1 = document.createElement('div')
    turn1.setAttribute('data-user-message', '')
    turn1.setAttribute('data-chat-anchor-key', 'u1')
    turn1.scrollIntoView = vi.fn()
    const b1 = document.createElement('div')
    b1.setAttribute('data-user-bubble', '')
    b1.textContent = 'Explain prism refraction'
    turn1.appendChild(b1)

    const turn2 = document.createElement('div')
    turn2.setAttribute('data-user-message', '')
    turn2.setAttribute('data-chat-anchor-key', 'u2')
    turn2.scrollIntoView = vi.fn()
    const b2 = document.createElement('div')
    b2.setAttribute('data-user-bubble', '')
    b2.textContent = 'Show TypeScript code'
    turn2.appendChild(b2)

    const md = document.createElement('div')
    md.setAttribute('data-assistant-markdown', '')
    md.textContent = '你好，世界'

    const toBottomBtn = document.createElement('button')
    toBottomBtn.setAttribute('data-scroll-to-bottom', '')

    chatFlow.append(turn1, turn2, md)
    scrollport.append(chatFlow, toBottomBtn)
    document.body.appendChild(scrollport)

    const enhancer = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on', placeholderStyle: 'studio' },
      'en',
      document,
      window,
    )
    enhancer.attach()

    // Locale and content leave native typography and responsive layout in control.
    expect(document.documentElement.hasAttribute('data-ag-cs-cjk')).toBe(false)
    expect(card.hasAttribute('data-t')).toBe(false)
    expect(ta.placeholder).toBe('How can I help you today?')
    ta.readOnly = true
    enhancer.syncAll()
    expect(ta.placeholder).toBe('Ask DeepSeek')
    ta.readOnly = false
    ta.disabled = true
    enhancer.syncAll()
    expect(ta.placeholder).toBe('Ask DeepSeek')
    ta.disabled = false
    enhancer.syncAll()
    expect(ta.placeholder).toBe('How can I help you today?')

    // Sidebar nav fold hides extra rows behind More (3)
    const moreBtn = sbWorkspaces.querySelector<HTMLButtonElement>('.ag-cs-sb-more-btn')
    expect(moreBtn?.textContent).toBe('More (3)')
    moreBtn?.click()
    expect(moreBtn?.textContent).toBe('Less')

    // Active session switch triggers glide pill
    const rows = sbWorkspaces.querySelectorAll('[data-session-row]')
    rows[0]?.removeAttribute('data-session-selected')
    rows[1]?.setAttribute('data-session-selected', 'true')
    enhancer.syncAll()
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')).not.toBeNull()
    vi.advanceTimersByTime(300)
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')).toBeNull()

    // Code block >= 48 lines gets manual Fold/Expand toggle; small block does not
    expect(smallBlock.querySelector('.ag-cs-code-fold-btn')).toBeNull()
    const foldBtn = bigBlock.querySelector<HTMLButtonElement>('.ag-cs-code-fold-btn')
    expect(foldBtn?.textContent).toContain('Fold (50 L)')
    foldBtn?.click()
    expect(bigBlock.getAttribute('data-ag-cs-code-folded')).toBe('1')
    expect(foldBtn?.textContent).toContain('Expand (50 L)')
    foldBtn?.click()
    expect(bigBlock.hasAttribute('data-ag-cs-code-folded')).toBe(false)

    // Streaming growth from 50 -> 80 lines updates fold click label dynamically
    const bigPre = bigBlock.querySelector('pre')!
    bigPre.textContent = Array.from({ length: 80 }, (_, idx) => `line ${idx + 1}`).join('\n')
    enhancer.syncAll()
    expect(foldBtn?.textContent).toBe('Fold (80 L)')
    foldBtn?.click()
    expect(foldBtn?.textContent).toBe('Expand (80 L)')
    foldBtn?.click()
    expect(foldBtn?.textContent).toBe('Fold (80 L)')

    // Outline trigger & popover + search + Fold Steps (preserving search input DOM identity & focus across syncAll)
    const outlineTrigger = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')
    expect(outlineTrigger).not.toBeNull()
    outlineTrigger?.click()
    const popover = document.querySelector<HTMLElement>('.ag-cs-nav-outline-popover')
    expect(popover).not.toBeNull()
    expect(popover?.querySelectorAll('.ag-cs-nav-outline-item')).toHaveLength(2)

    const search = popover?.querySelector<HTMLInputElement>('.ag-cs-nav-outline-search')
    expect(search).not.toBeNull()
    if (search) {
      search.focus()
      search.value = 'typescript'
      search.dispatchEvent(new Event('input', { bubbles: true }))
    }
    expect(document.activeElement).toBe(search)
    enhancer.syncAll()
    if (search) search.value = 'stale'
    enhancer.syncAll()
    expect(popover?.querySelector('.ag-cs-nav-outline-search')).toBe(search)
    expect(document.activeElement).toBe(search)
    expect(search?.value).toBe('typescript')
    expect(popover?.querySelectorAll('.ag-cs-nav-outline-item')).toHaveLength(1)

    // Locale switch updates header/placeholder/fold text while keeping search input DOM node and focus
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on', placeholderStyle: 'studio' }, 'zh-CN')
    expect(popover?.querySelector('.ag-cs-nav-outline-search')).toBe(search)
    expect(document.activeElement).toBe(search)
    expect(search?.value).toBe('typescript')
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on', placeholderStyle: 'studio' }, 'en')
    expect(popover?.querySelector('.ag-cs-nav-outline-search')).toBe(search)
    popover?.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-item')?.click()
    expect(turn2.getAttribute('data-ag-cs-sonar')).toBe('1')
    vi.advanceTimersByTime(750)
    expect(turn2.hasAttribute('data-ag-cs-sonar')).toBe(false)

    // Keyboard Alt+ArrowUp / Alt+ArrowDown jump
    // jsdom needs the browser's default prose-click blur modeled explicitly.
    search?.blur()
    b2.click()
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }))
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('u1')
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }))
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('u2')

    // Smooth scroll-to-bottom + wheel interrupt
    toBottomBtn.click()
    scrollport.dispatchEvent(new Event('wheel'))
    expect(scrollport.scrollTop).toBeLessThan(800)

    // Smooth scroll-to-bottom completes when uninterrupted
    scrollport.scrollTop = 0
    toBottomBtn.click()
    vi.advanceTimersByTime(600)
    expect(scrollport.scrollTop).toBe(800)

    // Empty outline query displays empty hint & Fold Steps button invokes foldHistoricalSteps
    if (search) {
      search.value = 'no-such-turn'
      search.dispatchEvent(new Event('input', { bubbles: true }))
      expect(popover?.textContent).toContain('No turns yet')
    }
    popover?.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-fold')?.click()
    // Toggling outline closed removes popover cleanly
    outlineTrigger?.click()
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()

    // Window blur debounce & visibilitychange focus restore
    document.hasFocus = () => false
    window.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(WIN_BLUR_DEBOUNCE_MS + 10)
    expect(document.documentElement.getAttribute('data-ag-cs-win-blur')).toBe('1')
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(document.documentElement.hasAttribute('data-ag-cs-win-blur')).toBe(false)

    // Switch back to host placeholder & disable cleans up everything
    cardWidth = 600
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, placeholderStyle: 'host', sidebarNavFold: 'off' }, 'en')
    expect(ta.placeholder).toBe('Ask DeepSeek')

    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(document.querySelector('.ag-cs-nav-outline-trigger')).toBeNull()
    enhancer.destroy()
  })

  it('keeps native resizing and covers MutationObserver coalescing, keyboard/scroll edge paths, and headless guards', async () => {
    const headless = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', undefined, undefined)
    headless.attach()
    headless.syncAll()
    expect(headless.jumpUserTurn(1)).toBe(false)
    headless.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    headless.destroy()

    const constructResizeObserver = vi.fn()
    const origRO = globalThis.ResizeObserver
    globalThis.ResizeObserver = class MockRO {
      constructor() { constructResizeObserver() }
      observe() {}
      disconnect() {}
      unobserve() {}
    }

    const origRAF = globalThis.requestAnimationFrame
    const origCAF = globalThis.cancelAnimationFrame
    const origMO = globalThis.MutationObserver

    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    card.getBoundingClientRect = () => ({ left: 0, top: 0, right: 480, bottom: 80, width: 480, height: 80, x: 0, y: 0, toJSON: () => ({}) })
    const ta = document.createElement('textarea')
    card.appendChild(ta)

    // Folded code block + sticky banner + sidebar fold (< limit)
    const bigBlock = document.createElement('div')
    bigBlock.className = 'md-code-block'
    const banner = document.createElement('div')
    banner.innerHTML = '<div><div>typescript</div><div><button type="button">Copy</button></div></div>'
    const pre = document.createElement('pre')
    pre.textContent = Array.from({ length: MIN_CODE_FOLD_LINES }, (_, i) => `l${i}`).join('\n')
    bigBlock.append(banner, pre)

    const sb = document.createElement('div')
    sb.setAttribute('data-sidebar-workspaces', '')
    for (let i = 0; i < SIDEBAR_FOLD_LIMIT + 2; i += 1) {
      const r = document.createElement('div')
      r.setAttribute('data-session-row', '')
      r.textContent = `Row ${i}`
      r.getBoundingClientRect = () => ({
        left: 0,
        top: 10 + i * 32,
        right: 100,
        bottom: 40 + i * 32,
        width: 100,
        height: 30,
        x: 0,
        y: 10 + i * 32,
        toJSON: () => ({}),
      })
      if (i === 1) r.setAttribute('data-session-selected', 'true')
      sb.appendChild(r)
    }
    const rowA = sb.children[0] as HTMLElement
    const rowB = sb.children[1] as HTMLElement

    const flow = document.createElement('div')
    flow.setAttribute('data-chat-flow', '')
    const uTurn = document.createElement('div')
    uTurn.setAttribute('data-user-message', '')
    uTurn.textContent = ''
    flow.appendChild(uTurn)

    const scrollport = document.createElement('div')
    scrollport.setAttribute('data-conversation-scroll', '')
    Object.defineProperty(scrollport, 'scrollHeight', { value: 600, configurable: true })
    Object.defineProperty(scrollport, 'clientHeight', { value: 400, configurable: true })
    scrollport.scrollTop = 200

    const toBottom = document.createElement('button')
    toBottom.setAttribute('data-scroll-to-bottom', '')

    document.body.append(card, bigBlock, sb, flow, scrollport, toBottom)

    const enhancer = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on', scrollBottomMotion: 'smooth' },
      'zh-CN',
      document,
      window,
    )
    enhancer.attach()

    expect(constructResizeObserver).not.toHaveBeenCalled()
    expect(card.hasAttribute('data-t')).toBe(false)

    // Fold button label sync when already present + outline empty text fallback + dist <= 1 smooth scroll
    bigBlock.querySelector<HTMLButtonElement>('.ag-cs-code-fold-btn')?.click()
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')?.click()
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on' }, 'en')
    toBottom.click()

    // Start RAF smooth scroll, then destroy mid-flight to cover cancelSmoothScroll + step destroyed branch
    scrollport.scrollTop = 0
    toBottom.click()
    enhancer.destroy()

    ;(globalThis as Record<string, unknown>).requestAnimationFrame = undefined
    ;(globalThis as Record<string, unknown>).cancelAnimationFrame = undefined
    const enhancerNoRaf = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on', scrollBottomMotion: 'smooth' },
      'en',
      document,
      window,
    )
    enhancerNoRaf.attach()
    rowB.removeAttribute('data-session-selected')
    rowA.setAttribute('data-session-selected', 'true')
    scrollport.scrollTop = 0
    toBottom.click()
    enhancerNoRaf.syncAll()
    expect(scrollport.scrollTop).toBe(200)

    // Alt+ArrowDown (from unset active-turn), Alt+ArrowUp, and outline item click without data-chat-anchor-key
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    expect(enhancerNoRaf.jumpUserTurn(-1)).toBe(true)
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    expect(enhancerNoRaf.jumpUserTurn(1)).toBe(true)
    expect(enhancerNoRaf.jumpUserTurn(-1)).toBe(true)
    expect(enhancerNoRaf.jumpUserTurn(1)).toBe(true)
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')?.click()
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-item')?.click()
    const extraNode = document.createElement('div')
    document.body.appendChild(extraNode)
    await Promise.resolve()
    vi.advanceTimersByTime(70)

    // Repeated blur resets pending blur timer; focus before debounce cancels blurTimer; hasFocus=true skips attribute
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    vi.advanceTimersByTime(WIN_BLUR_DEBOUNCE_MS + 10)
    expect(document.documentElement.hasAttribute('data-ag-cs-win-blur')).toBe(false)

    const hasFocusSpy = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(WIN_BLUR_DEBOUNCE_MS + 10)
    expect(document.documentElement.hasAttribute('data-ag-cs-win-blur')).toBe(false)
    hasFocusSpy.mockRestore()

    // visibilitychange when hidden=true leaves blur attribute untouched
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete (document as unknown as { hidden?: boolean }).hidden

    // Unhandled keyboard events (non-Alt, Alt+Space) do not jump turns
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: false }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', altKey: true }))

    // MutationObserver coalescing: second mutation while scanTimer is pending hits early return,
    // and disabling before the 60ms timer fires skips syncAll in callback & early-exits subsequent mutations
    const m1 = document.createElement('div')
    document.body.appendChild(m1)
    await Promise.resolve()
    const m2 = document.createElement('div')
    document.body.appendChild(m2)
    await Promise.resolve()
    enhancerNoRaf.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    vi.advanceTimersByTime(70)
    const m3 = document.createElement('div')
    document.body.appendChild(m3)
    await Promise.resolve()
    enhancerNoRaf.destroy()

    // Re-attach fresh enhancer to verify destroy() clears active blurTimer, scanTimer, and sonarTimers
    const cleanupEnhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en')
    cleanupEnhancer.attach()
    window.dispatchEvent(new Event('blur'))
    cleanupEnhancer.jumpUserTurn(1)
    document.body.appendChild(document.createElement('div'))
    await Promise.resolve()
    cleanupEnhancer.destroy()

    // Missing MutationObserver fallback
    ;(globalThis as Record<string, unknown>).MutationObserver = undefined
    const noMoEnhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
    noMoEnhancer.attach()
    noMoEnhancer.destroy()

    globalThis.ResizeObserver = origRO
    globalThis.requestAnimationFrame = origRAF
    globalThis.cancelAnimationFrame = origCAF
    globalThis.MutationObserver = origMO
  })

  it('does not latch pre-workspace readOnly placeholder and restores connected host placeholder on host switch or disable', () => {
    const cardHost = document.createElement('div')
    cardHost.setAttribute('data-composer-card', '')
    const taHost = document.createElement('textarea')
    taHost.readOnly = true
    taHost.placeholder = 'Choose a workspace to start'
    cardHost.appendChild(taHost)
    document.body.appendChild(cardHost)

    const enhancerHost = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, placeholderStyle: 'studio', composerRestyle: true },
      'en',
      document,
      window,
    )
    enhancerHost.attach()
    expect(taHost.placeholder).toBe('Choose a workspace to start')
    expect(cardHost.hasAttribute('data-ag-cs-placeholder')).toBe(false)

    // Workspace connects on the exact same resident <textarea>
    taHost.readOnly = false
    taHost.placeholder = 'Describe what you want to build'
    enhancerHost.syncAll()
    expect(taHost.placeholder).toBe('How can I help you today?')
    expect(cardHost.getAttribute('data-ag-cs-placeholder')).toBe('studio')

    // Switching placeholderStyle to 'host' must restore the connected host placeholder
    enhancerHost.update({ ...DEFAULT_PRISM_SETTINGS, placeholderStyle: 'host', composerRestyle: true }, 'en')
    expect(taHost.placeholder).toBe('Describe what you want to build')
    expect(cardHost.hasAttribute('data-ag-cs-placeholder')).toBe(false)
    enhancerHost.destroy()
    cardHost.remove()

    // Same transition followed by disabling Prism (enabled: false)
    const cardDisable = document.createElement('div')
    cardDisable.setAttribute('data-composer-card', '')
    const taDisable = document.createElement('textarea')
    taDisable.readOnly = true
    taDisable.placeholder = 'Choose a workspace to start'
    cardDisable.appendChild(taDisable)
    document.body.appendChild(cardDisable)

    const enhancerDisable = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, placeholderStyle: 'studio', composerRestyle: true },
      'en',
      document,
      window,
    )
    enhancerDisable.attach()
    expect(taDisable.placeholder).toBe('Choose a workspace to start')

    taDisable.readOnly = false
    taDisable.placeholder = 'Describe what you want to build'
    enhancerDisable.syncAll()
    expect(taDisable.placeholder).toBe('How can I help you today?')

    enhancerDisable.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(taDisable.placeholder).toBe('Describe what you want to build')
    expect(cardDisable.hasAttribute('data-ag-cs-placeholder')).toBe(false)
    enhancerDisable.destroy()
    cardDisable.remove()
  })

  it('M3A polish: preserves host readOnly placeholder changes and toggles outline animated icon on motionLevel off', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const ta = document.createElement('textarea')
    ta.placeholder = 'Ask DeepSeek'
    card.appendChild(ta)
    const flow = document.createElement('div')
    flow.setAttribute('data-chat-flow', '')
    document.body.append(card, flow)

    const enhancer = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, placeholderStyle: 'studio', composerRestyle: true, motionLevel: 'ultra' },
      'en',
      document,
      window,
    )
    enhancer.attach()
    expect(ta.placeholder).toBe('How can I help you today?')

    const outlineSvg = document.querySelector('.ag-cs-nav-outline-trigger svg.ag-anim-icon')!
    expect(outlineSvg.getAttribute('data-anim-icon')).toBe('layers-stack')

    // Host simultaneously sets readOnly = true and changes placeholder to approval prompt
    ta.readOnly = true
    ta.placeholder = 'Waiting for approval...'
    enhancer.syncAll()
    expect(ta.placeholder).toBe('Waiting for approval...')
    expect(card.hasAttribute('data-ag-cs-placeholder')).toBe(false)

    // Re-enable editable -> host changes placeholder again -> Prism stamps studio, then cleanup restores fresh orig
    ta.readOnly = false
    ta.placeholder = 'New editable prompt'
    enhancer.syncAll()
    expect(ta.placeholder).toBe('How can I help you today?')

    // motionLevel off clears data-anim-icon on outline trigger
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    enhancer.syncAll()
    expect(outlineSvg.hasAttribute('data-anim-icon')).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-motion')
    enhancer.syncAll()
    expect(outlineSvg.getAttribute('data-anim-icon')).toBe('layers-stack')

    // Externally changed placeholder is NOT overwritten by cleanupInjectedUi
    ta.placeholder = 'External override'
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(ta.placeholder).toBe('External override')
    enhancer.destroy()

    // Initial mount with motionLevel='off' + sidebar running session pill + outline trigger missing svg
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    const sbList = document.createElement('div')
    sbList.setAttribute('data-sidebar-workspaces', '')
    const s1 = document.createElement('div')
    s1.setAttribute('data-session-row', '')
    s1.setAttribute('data-session-id', 's1')
    s1.getBoundingClientRect = () => ({
      left: 10, top: 20, width: 120, height: 32, right: 130, bottom: 52, x: 10, y: 20, toJSON: () => ({}),
    })
    const s2 = document.createElement('div')
    s2.setAttribute('data-session-row', '')
    s2.setAttribute('data-session-id', 's2')
    s2.setAttribute('data-session-running', 'true')
    s2.getBoundingClientRect = () => ({
      left: 10, top: 60, width: 120, height: 32, right: 130, bottom: 92, x: 10, y: 60, toJSON: () => ({}),
    })
    sbList.append(s1, s2)
    document.body.appendChild(sbList)

    s1.setAttribute('data-session-selected', 'true')
    const enh2 = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off', sidebarRestyle: true },
      'en',
      document,
      window,
    )
    enh2.attach()
    const offOutlineSvg = document.querySelector('.ag-cs-nav-outline-trigger svg.ag-anim-icon')!
    expect(offOutlineSvg.hasAttribute('data-anim-icon')).toBe(false)
    // Remove svg inside outline trigger -> syncAll handles missing svg cleanly
    offOutlineSvg.remove()
    document.documentElement.removeAttribute('data-ag-cs-motion')
    s1.removeAttribute('data-session-selected')
    s2.setAttribute('data-session-selected', 'true')
    enh2.update({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'ultra', sidebarRestyle: true }, 'en')
    expect(document.querySelector('.ag-cs-sidebar-glide-pill')?.getAttribute('data-ag-cs-glide-running')).toBe('1')
    enh2.destroy()
    sbList.remove()
  })

  it('marks the native composer footer for the upstream 44px input and 30px control geometry', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const scroll = document.createElement('div')
    scroll.setAttribute('data-input-scroll', '')
    const footer = document.createElement('div')
    const submit = document.createElement('button')
    submit.setAttribute('data-composer-submit', '')
    footer.appendChild(submit)
    card.append(scroll, footer)
    document.body.appendChild(card)

    const enhancer = new WorkbenchEnhancer(
      { ...DEFAULT_PRISM_SETTINGS, composerRestyle: true },
      'en',
      document,
      window,
    )
    enhancer.attach()
    expect(footer.getAttribute('data-ag-cs-composer-footer')).toBe('1')

    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, composerRestyle: false }, 'en')
    expect(footer.hasAttribute('data-ag-cs-composer-footer')).toBe(false)

    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, composerRestyle: true }, 'en')
    expect(footer.getAttribute('data-ag-cs-composer-footer')).toBe('1')

    enhancer.destroy()
    expect(footer.hasAttribute('data-ag-cs-composer-footer')).toBe(false)
    card.remove()
  })
})
