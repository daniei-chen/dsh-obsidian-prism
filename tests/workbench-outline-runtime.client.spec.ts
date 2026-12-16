// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkbenchEnhancer } from '../src/theme/client/runtime/workbench-enhancer.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

const SONAR_MS = 720

interface TurnSpec {
  label: string
  turn?: string
  key?: string
  hidden?: boolean
}

function conversation(specs: TurnSpec[]) {
  const content = document.createElement('main')
  content.setAttribute('data-conversation-content', '')
  content.setAttribute('data-conversation-session', 'session-a')
  content.setAttribute('data-content-phase', 'active')
  const scrollport = document.createElement('div')
  scrollport.setAttribute('data-conversation-scroll', '')
  const flow = document.createElement('div')
  flow.setAttribute('data-chat-flow', '')
  const turns = specs.map(spec => {
    const turn = document.createElement('div')
    turn.setAttribute('data-user-message', '')
    if (spec.key !== undefined) turn.setAttribute('data-chat-anchor-key', spec.key)
    if (spec.turn !== undefined) turn.setAttribute('data-chat-turn', spec.turn)
    const bubble = document.createElement('div')
    bubble.setAttribute('data-user-bubble', '')
    bubble.textContent = spec.label
    turn.append(bubble)
    if (spec.hidden === true) turn.hidden = true
    return turn
  })
  flow.append(...turns)
  scrollport.append(flow)
  content.append(scrollport)
  document.body.append(content)
  return { content, scrollport, flow, turns }
}

function outlineItems(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('button.ag-cs-nav-outline-item')]
}

function keydown(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

describe('workbench outline runtime and sonar lifecycle', () => {
  let controller: WorkbenchEnhancer | undefined

  const makeEnhancer = (): WorkbenchEnhancer => {
    controller = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
    controller.attach()
    return controller
  }

  const openOutline = () => {
    const trigger = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')
    expect(trigger).not.toBeNull()
    trigger!.click()
    return {
      trigger: trigger!,
      popover: document.querySelector<HTMLElement>('.ag-cs-nav-outline-popover')!,
      search: document.querySelector<HTMLInputElement>('.ag-cs-nav-outline-search')!,
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-prism-native')
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    document.documentElement.removeAttribute('data-ag-cs-motion')
  })

  afterEach(() => {
    controller?.destroy()
    controller = undefined
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-prism-native')
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    document.documentElement.removeAttribute('data-ag-cs-motion')
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('keeps the legacy outline out of native host mode and exposes turn metadata, visibility and #N filtering', () => {
    const { turns } = conversation([
      { label: 'First heading', turn: '2', key: 'first' },
      { label: 'Second heading', turn: '5', key: 'second' },
      { label: 'Hidden heading', turn: '7', key: 'hidden', hidden: true },
      { label: 'Third heading', key: 'third' },
    ])
    document.documentElement.setAttribute('data-ag-prism-native', '')
    const enhancer = makeEnhancer()
    expect(document.querySelector('.ag-cs-nav-outline-trigger')).toBeNull()
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()

    document.documentElement.removeAttribute('data-ag-prism-native')
    enhancer.syncAll()
    const trigger = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')
    expect(trigger?.getAttribute('aria-expanded')).toBe('false')
    trigger?.click()

    const popover = document.querySelector<HTMLElement>('.ag-cs-nav-outline-popover')
    expect(popover?.getAttribute('role')).toBe('region')
    expect(popover?.getAttribute('aria-label')).toBe('Outline')
    const search = popover?.querySelector<HTMLInputElement>('.ag-cs-nav-outline-search')
    expect(search?.getAttribute('aria-label')).toBe('Filter conversation turns...')
    expect(outlineItems().map(item => item.textContent)).toEqual([
      '2. First heading', '5. Second heading', '4. Third heading',
    ])
    expect(outlineItems().map(item => item.getAttribute('data-turn-num'))).toEqual(['2', '5', '4'])
    expect(turns[2]!.hasAttribute('data-user-message')).toBe(true)

    search!.value = '#5'
    search!.dispatchEvent(new Event('input', { bubbles: true }))
    expect(outlineItems().map(item => item.textContent)).toEqual(['5. Second heading'])
    search!.value = 'third'
    search!.dispatchEvent(new Event('input', { bubbles: true }))
    expect(outlineItems().map(item => item.textContent)).toEqual(['4. Third heading'])
    search!.value = '#99'
    search!.dispatchEvent(new Event('input', { bubbles: true }))
    expect(outlineItems()).toHaveLength(0)
    expect(popover?.querySelector('.ag-cs-nav-outline-list')?.textContent).toContain('No turns yet')

    turns[2]!.hidden = false
    search!.value = ''
    search!.dispatchEvent(new Event('input', { bubbles: true }))
    enhancer.syncAll()
    expect(outlineItems().map(item => item.textContent)).toEqual([
      '2. First heading', '5. Second heading', '7. Hidden heading', '4. Third heading',
    ])

    document.documentElement.setAttribute('data-ag-prism-native', '')
    enhancer.syncAll()
    expect(document.querySelector('.ag-cs-nav-outline-trigger')).toBeNull()
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()
  })

  it('supports Enter/Escape, native-control Escape boundaries, active-row tracking and stable item identity', () => {
    const { turns } = conversation([
      { label: 'First heading', key: 'first' },
      { label: 'Second heading', key: 'second' },
      { label: 'Third heading', key: 'third' },
    ])
    for (const turn of turns) turn.scrollIntoView = vi.fn()
    const enhancer = makeEnhancer()
    document.documentElement.setAttribute('data-ag-cs-active-turn', 'first')
    const { popover, search } = openOutline()
    const initial = outlineItems()
    expect(initial.map(item => item.textContent)).toEqual([
      '1. First heading', '2. Second heading', '3. Third heading',
    ])
    expect(initial[0]!.getAttribute('data-active')).toBe('1')
    expect(initial[0]!.getAttribute('aria-current')).toBe('true')
    expect(initial[1]!.hasAttribute('data-active')).toBe(false)

    search.focus()
    enhancer.syncAll()
    enhancer.syncAll()
    expect(outlineItems()).toEqual(initial)
    expect(document.activeElement).toBe(search)
    expect(popover.querySelector('.ag-cs-nav-outline-search')).toBe(search)

    search.value = 'second'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    expect(outlineItems().map(item => item.textContent)).toEqual(['2. Second heading'])
    search.focus()
    const enter = keydown(search, { key: 'Enter' })
    expect(enter.defaultPrevented).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('second')
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    expect(turns[1]!.scrollIntoView).toHaveBeenCalledOnce()
    expect(outlineItems()[0]!.getAttribute('data-active')).toBe('1')

    search.value = ''
    search.dispatchEvent(new Event('input', { bubbles: true }))
    const escape = keydown(search, { key: 'Escape' })
    expect(escape.defaultPrevented).toBe(true)
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()
    const trigger = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')!
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    trigger.click()
    const textarea = document.createElement('textarea')
    document.body.appendChild(textarea)
    textarea.focus()
    const nativeEscape = keydown(textarea, { key: 'Escape' })
    expect(nativeEscape.defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-cs-nav-outline-popover')).not.toBeNull()
    textarea.blur()
    const documentEscape = keydown(document, { key: 'Escape' })
    expect(documentEscape.defaultPrevented).toBe(true)
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()

    trigger.click()
    const reopened = outlineItems()
    expect(enhancer.jumpUserTurn(1)).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('third')
    expect(reopened[2]!.getAttribute('data-active')).toBe('1')
    expect(reopened[1]!.hasAttribute('data-active')).toBe(false)
    expect(outlineItems()).toEqual(reopened)
    expect(turns[1]!.hasAttribute('data-ag-cs-sonar')).toBe(false)
    expect(turns[2]!.getAttribute('data-ag-cs-sonar')).toBe('1')
  })

  it('anchors outline navigation to the local scrollport with a 16px offset and falls back without geometry', () => {
    const { scrollport, turns } = conversation([{ label: 'First heading', key: 'first' }])
    const turn = turns[0]!
    let scrollTop = 300
    Object.defineProperty(scrollport, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => { scrollTop = value },
    })
    scrollport.getBoundingClientRect = () => ({ top: 100, height: 500 } as DOMRect)
    turn.getBoundingClientRect = () => ({ top: 180, height: 40 } as DOMRect)
    const scrollTo = vi.fn()
    Object.defineProperty(scrollport, 'scrollTo', { configurable: true, value: scrollTo })
    const scrollIntoView = vi.fn()
    turn.scrollIntoView = scrollIntoView
    makeEnhancer()
    openOutline()

    outlineItems()[0]!.click()
    expect(scrollTo).toHaveBeenCalledWith({ top: 364, behavior: 'smooth' })
    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(turn.getAttribute('data-ag-cs-sonar')).toBe('1')

    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    scrollTo.mockClear()
    outlineItems()[0]!.click()
    expect(scrollTo).toHaveBeenCalledWith({ top: 364, behavior: 'auto' })

    scrollport.getBoundingClientRect = () => ({ top: 100, height: 0 } as DOMRect)
    scrollTo.mockClear()
    outlineItems()[0]!.click()
    expect(scrollTo).not.toHaveBeenCalled()
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' })

    document.documentElement.removeAttribute('data-ag-cs-motion')
    scrollIntoView.mockClear()
    outlineItems()[0]!.click()
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  })

  it('retargets and clears sonar pulses on re-jump, detach, disable, and destroy', () => {
    const { turns } = conversation([
      { label: 'First heading', key: 'first' },
      { label: 'Second heading', key: 'second' },
    ])
    for (const turn of turns) turn.scrollIntoView = vi.fn()
    const enhancer = makeEnhancer()
    openOutline()

    expect(enhancer.jumpUserTurn(1)).toBe(true)
    expect(turns[0]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    vi.advanceTimersByTime(400)
    expect(enhancer.jumpUserTurn(1)).toBe(true)
    expect(turns[0]!.hasAttribute('data-ag-cs-sonar')).toBe(false)
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    vi.advanceTimersByTime(400)
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    vi.advanceTimersByTime(SONAR_MS - 400)
    expect(turns[1]!.hasAttribute('data-ag-cs-sonar')).toBe(false)

    expect(enhancer.jumpUserTurn(1)).toBe(true)
    vi.advanceTimersByTime(400)
    expect(enhancer.jumpUserTurn(1)).toBe(true)
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    vi.advanceTimersByTime(400)
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    vi.advanceTimersByTime(SONAR_MS - 400)
    expect(turns[1]!.hasAttribute('data-ag-cs-sonar')).toBe(false)

    expect(enhancer.jumpUserTurn(-1)).toBe(true)
    expect(turns[0]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    turns[0]!.remove()
    vi.advanceTimersByTime(SONAR_MS)
    expect(turns[0]!.hasAttribute('data-ag-cs-sonar')).toBe(false)

    expect(enhancer.jumpUserTurn(1)).toBe(true)
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(turns[1]!.hasAttribute('data-ag-cs-sonar')).toBe(false)
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()
    expect(document.querySelector('.ag-cs-nav-outline-trigger')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)

    enhancer.update(DEFAULT_PRISM_SETTINGS, 'en')
    expect(enhancer.jumpUserTurn(1)).toBe(true)
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    enhancer.destroy()
    expect(turns[1]!.hasAttribute('data-ag-cs-sonar')).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-cs-active-turn')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(enhancer.jumpUserTurn(1)).toBe(false)
  })
})
