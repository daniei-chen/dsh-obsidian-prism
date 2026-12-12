// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { foldHistoricalSteps, WorkbenchEnhancer } from '../src/theme/client/runtime/workbench-enhancer.ts'

describe('beta.10 native code-card lifetime and folding', () => {
  let controller: WorkbenchEnhancer
  const card = (lines = 52) => {
    const block = document.createElement('div')
    block.className = 'md-code-block'
    block.innerHTML = '<div><div><span>TypeScript</span><div><button>Copy</button></div></div></div><pre></pre>'
    block.querySelector('pre')!.textContent = Array.from({ length: lines }, (_, i) => `line${i}`).join('\n')
    return block
  }
  const button = (block: Element) => block.querySelector<HTMLButtonElement>('.ag-cs-code-fold-btn')
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    controller = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
    controller.attach()
  })
  afterEach(() => { controller.destroy(); vi.restoreAllMocks(); vi.useRealTimers() })

  it('defers the trailing streaming fence but admits completed fences and catches completion', async () => {
    const response = document.createElement('div')
    response.setAttribute('data-assistant-markdown', '')
    response.setAttribute('data-streaming', 'true')
    const first = card(), tail = card()
    response.append(first, document.createElement('p'), tail)
    document.body.append(response)
    await vi.advanceTimersByTimeAsync(100)
    expect(button(first)).not.toBeNull()
    expect(button(tail)).toBeNull()
    expect(tail.hasAttribute('data-ag-cs-code-folded')).toBe(false)
    response.removeAttribute('data-streaming')
    await vi.advanceTimersByTimeAsync(100)
    const admitted = button(tail)!
    admitted.click()
    expect(tail.getAttribute('data-ag-cs-code-folded')).toBe('1')
    response.setAttribute('data-streaming', 'true')
    await vi.advanceTimersByTimeAsync(100)
    expect(button(tail)).toBeNull()
    expect(tail.hasAttribute('data-ag-cs-code-folded')).toBe(false)
    admitted.click()
    expect(tail.hasAttribute('data-ag-cs-code-folded')).toBe(false)
    response.append(document.createElement('p'))
    await vi.advanceTimersByTimeAsync(100)
    expect(button(tail)).not.toBeNull()
  })

  it('anchors folding to its own scrollport using pre-mutation geometry without forwarding native clicks', () => {
    const other = document.createElement('div'), port = document.createElement('div')
    other.setAttribute('data-conversation-scroll', '')
    port.setAttribute('data-conversation-scroll', '')
    const block = card()
    port.append(block); document.body.append(other, port)
    port.scrollTop = 800; other.scrollTop = 200
    const measured: boolean[] = []
    block.getBoundingClientRect = () => {
      measured.push(block.hasAttribute('data-ag-cs-code-folded'))
      return { top: -120 } as DOMRect
    }
    port.getBoundingClientRect = () => ({ top: 80 }) as DOMRect
    const nativeClick = vi.fn()
    port.addEventListener('click', nativeClick)
    controller.syncAll()
    button(block)!.click()
    expect(measured).toEqual([false])
    expect(port.scrollTop).toBe(588)
    expect(other.scrollTop).toBe(200)
    expect(nativeClick).not.toHaveBeenCalled()
    button(block)!.click()
    expect(port.scrollTop).toBe(588)
    expect(measured).toEqual([false])
  })

  it('does not subtract the sticky-header offset again after the last code card clamps scrolling', () => {
    const port = document.createElement('div'), block = card()
    port.setAttribute('data-conversation-scroll', '')
    port.append(block); document.body.append(port)
    let position = 1428
    const limit = () => block.hasAttribute('data-ag-cs-code-folded') ? 771 : 35000
    Object.defineProperty(port, 'scrollTop', {
      get: () => Math.min(position, limit()),
      set: (next: number) => { position = Math.min(next, limit()) },
    })
    block.getBoundingClientRect = () => ({ top: -73 }) as DOMRect
    port.getBoundingClientRect = () => ({ top: 47 }) as DOMRect
    controller.syncAll()
    button(block)!.click()
    expect(port.scrollTop).toBe(771)
  })

  it('uses explicit line nodes and notices equal-length edits that change line count', () => {
    const block = card(1), pre = block.querySelector('pre')!
    pre.replaceChildren(...Array.from({ length: 50 }, () => {
      const line = document.createElement('span'); line.className = 'code-line'; line.textContent = 'x'; return line
    }))
    document.body.append(block); controller.syncAll()
    expect(button(block)?.textContent).toBe('Fold (50 L)')
    const original = button(block)!
    pre.textContent = 'x\n'.repeat(49) + 'xx'
    controller.syncAll()
    expect(button(block)).toBe(original)
    expect(button(block)?.textContent).toBe('Fold (50 L)')
    pre.textContent = 'x'.repeat(100)
    controller.syncAll()
    expect(button(block)).toBeNull()
  })

  it('rebinds replaced code nodes and repairs removed actions without stale button effects', () => {
    const block = card()
    document.body.append(block); controller.syncAll()
    const retired = button(block)!
    block.querySelector('pre')!.replaceWith(card(70).querySelector('pre')!)
    controller.syncAll()
    expect(button(block)).not.toBe(retired)
    retired.click()
    expect(block.hasAttribute('data-ag-cs-code-folded')).toBe(false)
    const replacement = button(block)!
    replacement.remove()
    controller.syncAll()
    expect(button(block)).toBe(replacement)
    expect(button(block)?.textContent).toBe('Fold (70 L)')
    controller.destroy()
    retired.click(); replacement.click()
    expect(block.hasAttribute('data-ag-cs-code-folded')).toBe(false)
  })

  it.each(['actions', 'header'] as const)('preserves a user fold when the native %s is replaced', part => {
    const block = card()
    document.body.append(block); controller.syncAll()
    const pre = block.querySelector('pre')!
    const fold = button(block)!
    fold.click()
    expect(block.getAttribute('data-ag-cs-code-folded')).toBe('1')
    const oldHeader = block.firstElementChild!
    const oldActions = oldHeader.firstElementChild!.lastElementChild!
    const replacement = card().firstElementChild!
    if (part === 'header') oldHeader.replaceWith(replacement)
    else oldActions.replaceWith(replacement.firstElementChild!.lastElementChild!)
    controller.syncAll()
    expect(block.querySelector('pre')).toBe(pre)
    expect(button(block)).toBe(fold)
    expect(block.getAttribute('data-ag-cs-code-folded')).toBe('1')
    expect(fold.textContent).toBe('Expand (52 L)')
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(oldActions.hasAttribute('data-ag-cs-code-actions')).toBe(false)
    if (part === 'header') expect(oldHeader.hasAttribute('data-ag-cs-code-sticky')).toBe(false)
    fold.click()
    expect(block.hasAttribute('data-ag-cs-code-folded')).toBe(false)
    controller.destroy()
    expect(block.querySelector('[data-ag-cs-code-sticky], [data-ag-cs-code-actions]')).toBeNull()
  })

  it('restores only its own markers, including detached cards, and quiesces for short cards', async () => {
    const block = card(), short = card(3)
    block.firstElementChild!.setAttribute('data-ag-cs-code-sticky', 'host-before')
    document.body.append(block, short); controller.syncAll()
    button(block)!.click()
    block.firstElementChild!.setAttribute('data-ag-cs-code-sticky', 'host-after')
    const mutations = vi.fn()
    const observer = new MutationObserver(mutations)
    observer.observe(short, { subtree: true, attributes: true, childList: true })
    controller.syncAll(); controller.syncAll()
    await vi.advanceTimersByTimeAsync(200)
    expect(mutations).not.toHaveBeenCalled()
    observer.disconnect()
    block.remove(); controller.syncAll()
    expect(block.firstElementChild!.getAttribute('data-ag-cs-code-sticky')).toBe('host-after')
    expect(block.hasAttribute('data-ag-cs-code-folded')).toBe(false)
    controller.destroy()
    expect(short.firstElementChild!.hasAttribute('data-ag-cs-code-sticky')).toBe(false)
  })

  it('leaves editor, hidden and inactive native code alone', () => {
    document.documentElement.setAttribute('data-ag-prism-native', '')
    const active = document.createElement('div'), inactive = document.createElement('div')
    active.setAttribute('data-conversation-content', ''); active.setAttribute('data-content-phase', 'active')
    inactive.setAttribute('data-conversation-content', ''); inactive.setAttribute('data-content-phase', 'inactive')
    const enabled = card(), hidden = card(), editor = card(), background = card()
    hidden.hidden = true
    const input = document.createElement('div'); input.setAttribute('contenteditable', 'true'); input.append(editor)
    active.append(enabled, hidden, input); inactive.append(background); document.body.append(active, inactive)
    try {
      controller.syncAll()
      expect(button(enabled)).not.toBeNull()
      for (const block of [hidden, editor, background]) expect(button(block)).toBeNull()
    } finally { document.documentElement.removeAttribute('data-ag-prism-native') }
  })

  it('folds only historical steps in the supplied conversation and retains every latest-reply disclosure', () => {
    const scope = document.createElement('div')
    const row = () => {
      const wrap = document.createElement('div'); wrap.setAttribute('data-variant', 'think')
      wrap.innerHTML = '<button data-disclosure-row data-open="true" data-expandable="true">Reasoning</button>'
      const trigger = wrap.firstElementChild as HTMLButtonElement
      trigger.addEventListener('click', () => trigger.setAttribute('data-open', 'false'))
      return wrap
    }
    const latestUser = document.createElement('div'); latestUser.setAttribute('data-user-message', '')
    const oldA = row(), oldB = row(), latestA = row(), latestB = row(), outside = row()
    scope.append(oldA, oldB, latestUser, latestA, latestB)
    document.body.append(scope, outside)
    expect(foldHistoricalSteps(scope)).toBe(2)
    expect(oldA.firstElementChild!.getAttribute('data-open')).toBe('false')
    for (const wrap of [latestA, latestB, outside]) expect(wrap.firstElementChild!.getAttribute('data-open')).toBe('true')
  })
})
