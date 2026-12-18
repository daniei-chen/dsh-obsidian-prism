// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import {
  foldHistoricalSteps,
  MIN_CODE_FOLD_LINES,
  WIN_BLUR_DEBOUNCE_MS,
  WorkbenchEnhancer,
} from '../src/theme/client/runtime/workbench-enhancer.ts'
import type {
  PrismDomInterest,
  PrismDomSubscribe,
  PrismDomSubscription,
} from '../src/theme/client/runtime/dom-observation.ts'

const active: WorkbenchEnhancer[] = []

function makeEnhancer(observeDom?: PrismDomSubscribe): WorkbenchEnhancer {
  const enhancer = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window, observeDom)
  active.push(enhancer)
  return enhancer
}

function conversation(session: string, labels: readonly string[]): {
  content: HTMLElement
  flow: HTMLElement
  users: HTMLElement[]
} {
  const content = document.createElement('main')
  content.setAttribute('data-conversation-content', '')
  content.setAttribute('data-conversation-session', session)
  content.setAttribute('data-content-phase', 'active')
  const flow = document.createElement('div')
  flow.setAttribute('data-chat-flow', '')
  const users = labels.map((label) => {
    const user = document.createElement('div')
    user.setAttribute('data-user-message', '')
    user.textContent = label
    flow.append(user)
    return user
  })
  content.append(flow)
  document.body.append(content)
  return { content, flow, users }
}

function reasoningRow(): { wrapper: HTMLElement; trigger: HTMLButtonElement } {
  const wrapper = document.createElement('div')
  wrapper.setAttribute('data-variant', 'think')
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.setAttribute('data-disclosure-row', '')
  trigger.setAttribute('data-expandable', 'true')
  trigger.setAttribute('data-open', 'true')
  trigger.setAttribute('aria-expanded', 'true')
  trigger.textContent = 'Reasoning'
  trigger.addEventListener('click', () => {
    trigger.setAttribute('data-open', 'false')
    trigger.setAttribute('aria-expanded', 'false')
  })
  wrapper.append(trigger)
  return { wrapper, trigger }
}

function codeBlock(lines: number): HTMLElement {
  const block = document.createElement('div')
  block.className = 'md-code-block'
  block.innerHTML = `
    <div data-code-block-banner>
      <div class="heading"><span>TypeScript</span></div>
      <div class="actions"><button type="button">Copy</button></div>
    </div>
    <div data-code-block-content><pre><code></code></pre></div>`
  block.querySelector('code')!.textContent = Array.from({ length: lines }, (_, index) => `line ${index}`).join('\n')
  return block
}

describe('workbench runtime boundaries', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    document.documentElement.removeAttribute('data-ag-prism-native')
  })

  afterEach(() => {
    for (const enhancer of active.splice(0).reverse()) enhancer.destroy()
    document.body.replaceChildren()
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    document.documentElement.removeAttribute('data-ag-prism-native')
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('releases a shared observation on disable, restarts it on enable, and cannot publish a stale blur', () => {
    const unsubscribe = vi.fn()
    const subscription: PrismDomSubscription = {
      get active() { return true },
      update: vi.fn(),
      unsubscribe,
    }
    const subscribe = vi.fn((
      _interests: readonly PrismDomInterest[],
      _receive: unknown,
      _delivery?: unknown,
    ) => subscription)
    const enhancer = makeEnhancer(subscribe)
    enhancer.attach()
    expect(subscribe).toHaveBeenCalledOnce()

    window.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(100)
    enhancer.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(unsubscribe).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(WIN_BLUR_DEBOUNCE_MS + 20)
    expect(document.documentElement.hasAttribute('data-ag-cs-win-blur')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)

    enhancer.update(DEFAULT_PRISM_SETTINGS, 'en')
    expect(subscribe).toHaveBeenCalledTimes(2)
    enhancer.destroy()
    expect(unsubscribe).toHaveBeenCalledTimes(2)
  })

  it('keeps Prism-owned mutation records out of the shared observer delivery', () => {
    conversation('owned-mutation', ['first', 'second'])
    const subscribe = vi.fn((
      _interests: readonly PrismDomInterest[],
      _receive: unknown,
      _delivery?: { filter?: (record: MutationRecord) => boolean },
    ) => ({
      get active() { return true },
      update: vi.fn(),
      unsubscribe: vi.fn(),
    }))
    const enhancer = makeEnhancer(subscribe)
    enhancer.attach()
    const filter = subscribe.mock.calls[0]?.[2]?.filter
    expect(filter).toBeDefined()

    const owned = document.querySelector<HTMLElement>('.ag-cs-nav-outline-trigger')!
    const ownedRecord = {
      type: 'childList',
      target: document.body,
      addedNodes: [owned],
      removedNodes: [],
    } as unknown as MutationRecord
    const nativeRecord = {
      type: 'childList',
      target: document.body,
      addedNodes: [document.createElement('p')],
      removedNodes: [],
    } as unknown as MutationRecord
    expect(filter!(ownedRecord)).toBe(false)
    expect(filter!(nativeRecord)).toBe(true)
  })

  it('keeps the latest disclosure open in every conversation during a document-wide fold', () => {
    const first = conversation('first', ['first-old', 'first-latest'])
    const second = conversation('second', ['second-old', 'second-latest'])
    const firstOld = reasoningRow()
    const firstLatest = reasoningRow()
    const secondOld = reasoningRow()
    const secondLatest = reasoningRow()
    first.flow.insertBefore(firstOld.wrapper, first.users[1]!)
    first.flow.append(firstLatest.wrapper)
    second.flow.insertBefore(secondOld.wrapper, second.users[1]!)
    second.flow.append(secondLatest.wrapper)

    expect(foldHistoricalSteps(document)).toBe(2)
    expect(firstOld.trigger.getAttribute('aria-expanded')).toBe('false')
    expect(secondOld.trigger.getAttribute('aria-expanded')).toBe('false')
    expect(firstLatest.trigger.getAttribute('aria-expanded')).toBe('true')
    expect(secondLatest.trigger.getAttribute('aria-expanded')).toBe('true')
  })

  it('resolves only the PRE and actions owned by the outer code card', () => {
    const outer = codeBlock(MIN_CODE_FOLD_LINES + 4)
    const nested = codeBlock(3)
    const ownContent = outer.querySelector('[data-code-block-content]')!
    outer.insertBefore(nested, ownContent)
    document.body.append(outer)
    const enhancer = makeEnhancer()
    enhancer.attach()

    const outerFold = outer.querySelector<HTMLButtonElement>(':scope > [data-code-block-banner] .ag-cs-code-fold-btn')
    expect(outerFold?.getAttribute('data-lines')).toBe(String(MIN_CODE_FOLD_LINES + 4))
    expect(nested.querySelector('.ag-cs-code-fold-btn')).toBeNull()
  })

  it('preserves focus while a native action host replacement moves the owned fold control', () => {
    const block = codeBlock(MIN_CODE_FOLD_LINES)
    document.body.append(block)
    const enhancer = makeEnhancer()
    enhancer.attach()
    const fold = block.querySelector<HTMLButtonElement>('.ag-cs-code-fold-btn')!
    fold.focus()
    expect(document.activeElement).toBe(fold)

    const oldActions = block.querySelector('.actions')!
    const replacement = document.createElement('div')
    replacement.className = 'actions'
    replacement.innerHTML = '<button type="button">Copy</button>'
    oldActions.replaceWith(replacement)
    enhancer.syncAll()

    expect(block.querySelector('.ag-cs-code-fold-btn')).toBe(fold)
    expect(document.activeElement).toBe(fold)
  })

  it('does not adopt or delete foreign workbench controls', () => {
    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.className = 'ag-cs-nav-outline-trigger'
    trigger.setAttribute('data-host-owned', '')
    trigger.textContent = 'Host outline'
    document.body.append(trigger)
    const flow = document.createElement('div')
    flow.setAttribute('data-chat-flow', '')
    document.body.append(flow)

    const enhancer = makeEnhancer()
    enhancer.attach()
    expect(trigger.hasAttribute('aria-expanded')).toBe(false)
    const owned = [...document.querySelectorAll('.ag-cs-nav-outline-trigger')].find(element => element !== trigger)
    expect(owned).toBeDefined()

    enhancer.destroy()
    expect(trigger.isConnected).toBe(true)
    expect(trigger.getAttribute('data-host-owned')).toBe('')
    expect(owned?.isConnected).toBe(false)
  })
})
