// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism (upstream behavior).
// Added 2026-12-12: native context-menu ownership regressions and pinned-source review.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ContextMenuBtwController } from '../src/theme/client/runtime/context-menu-btw.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SHA256 = '6fbef8b8a6b939874e1e6c395affb1cb93c9d44638fde42108d77b218df7f247'
const fixture = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixturePresent = existsSync(resolve(fixture, 'context-menu-btw.js'))
const requireFixture = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
let controller: ContextMenuBtwController | undefined

function setup(commands = ['btw', 'plan', 'compact', 'learn', 'grill-me']) {
  document.body.innerHTML = '<main data-chat-flow><div data-assistant-markdown>Native message</div></main><div data-composer-card><div contenteditable="true" role="textbox"></div></div>'
  const flow = document.querySelector<HTMLElement>('main')!
  const message = flow.firstElementChild as HTMLElement
  const composer = document.querySelector<HTMLElement>('[contenteditable]')!
  const available = new Set(commands)
  controller = new ContextMenuBtwController({
    enabled: true, localeCode: 'en', hasActiveSession: () => true,
    hasCommand: name => available.has(name),
  })
  return { flow, message, composer, available }
}

function open(target: EventTarget, init: MouseEventInit = {}) {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 70, ...init })
  target.dispatchEvent(event)
  return event
}

function action(id: string) {
  return document.querySelector<HTMLButtonElement>(`[data-prism-ctx-action="${id}"]`)!
}

function selectText(element: Element) {
  const range = document.createRange()
  range.selectNodeContents(element)
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
}

function key(value: string, target: EventTarget = document, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

beforeEach(() => { document.body.replaceChildren(); window.getSelection()?.removeAllRanges() })
afterEach(() => {
  controller?.destroy(); controller = undefined
  window.getSelection()?.removeAllRanges()
  vi.restoreAllMocks(); vi.useRealTimers()
})

describe('native context-menu ownership and accessible lifetime', () => {
  it.each([
    '<a href="/native"><span>link</span></a>', '<button><span>control</span></button>',
    '<div role="button"><svg><path></path></svg></div>', '<div role="textbox"><span>editor</span></div>',
    '<div contenteditable="plaintext-only"><span>editor</span></div>',
    '<div class="monaco-editor"><span>code</span></div>', '<div class="cm-editor"><span>code</span></div>',
    '<aside><span>side pane</span></aside>', '<div role="dialog"><span>dialog</span></div>',
    '<div role="menu"><span>native menu</span></div>', '<div role="listbox"><span>model picker</span></div>',
    '<div data-composer-card><span>composer</span></div>', '<div data-resource-pane><span>resource</span></div>',
    '<div data-side-panel-focus-scope="true"><span>side chat</span></div>',
    '<div data-testid="side-question-panel"><span>side chat</span></div>',
    '<div class="ag-cs-inline-diff-card"><span>diff</span></div>',
    '<div class="ag-omni-menu"><span>omni</span></div>', '<video></video>', '<img>', '<canvas></canvas>',
    '<div hidden><span>hidden transcript</span></div>', '<div inert><span>inactive</span></div>',
  ])('leaves this native target untouched: %s', html => {
    const { message } = setup()
    message.innerHTML = html
    const target = message.querySelector('*:last-child')!
    expect(open(target).defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
  })

  it('respects a consumed event and accepts a text-node target in ordinary conversation prose', () => {
    const { message } = setup()
    const consumed = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    consumed.preventDefault(); message.dispatchEvent(consumed)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    expect(open(message.firstChild!).defaultPrevented).toBe(true)
    expect(action('copy')).not.toBeNull()
  })

  it('navigates the filtered menu with wrapping arrows, Home/End and Enter without submitting a prompt', () => {
    const { message, composer } = setup(['plan', 'compact'])
    const submit = vi.fn()
    document.addEventListener('submit', submit)
    try {
      open(message)
      expect(key('ArrowUp').defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(action('compact'))
      key('ArrowDown'); expect(document.activeElement).toBe(action('copy'))
      key('End'); expect(document.activeElement).toBe(action('compact'))
      key('Home'); expect(document.activeElement).toBe(action('copy'))
      key('ArrowDown'); expect(document.activeElement).toBe(action('plan'))
      expect(key('Enter', action('plan')).defaultPrevented).toBe(true)
      expect(composer.textContent).toBe('/plan > Native message\n\n')
      expect(submit).not.toHaveBeenCalled()
      expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    } finally { document.removeEventListener('submit', submit) }
  })

  it('keeps selection through menu mousedown and supports hover, Space, Tab and Escape', () => {
    const { message, composer } = setup()
    selectText(message); const before = window.getSelection()!.toString()
    open(message)
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    action('compact').dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    expect(window.getSelection()!.toString()).toBe(before)
    action('compact').dispatchEvent(new MouseEvent('mouseenter'))
    expect(document.activeElement).toBe(action('compact'))
    key(' ', action('compact'))
    expect(composer.textContent).toBe('/compact')
    open(message); expect(key('Tab').defaultPrevented).toBe(false)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    open(message); expect(key('Escape').defaultPrevented).toBe(true)
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
  })

  it('leaves editor, modified, consumed and composition key events with their native owner', () => {
    const { message, composer } = setup()
    for (const init of [{ isComposing: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]) {
      open(message); expect(key('ArrowDown', document, init).defaultPrevented).toBe(false)
      expect(document.activeElement).not.toBe(action('copy'))
    }
    const consumed = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    consumed.preventDefault(); document.dispatchEvent(consumed)
    expect(document.activeElement).not.toBe(action('copy'))
    composer.focus()
    expect(key('ArrowDown', composer).defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(composer)
  })

  it('binds dismissal listeners only while open, ignores menu scrolling, and releases on resize/disable', () => {
    const addDoc = vi.spyOn(document, 'addEventListener')
    const removeDoc = vi.spyOn(document, 'removeEventListener')
    const addWin = vi.spyOn(window, 'addEventListener')
    const removeWin = vi.spyOn(window, 'removeEventListener')
    const { message } = setup()
    expect(addDoc.mock.calls.filter(([type]) => ['pointerdown', 'keydown', 'scroll'].includes(type))).toEqual([])
    expect(addWin.mock.calls.filter(([type]) => ['blur', 'resize'].includes(type))).toEqual([])
    open(message)
    document.querySelector('.ag-cs-ctx-menu')!.dispatchEvent(new Event('scroll'))
    expect(document.querySelector('.ag-cs-ctx-menu')).not.toBeNull()
    window.dispatchEvent(new Event('resize'))
    expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    for (const [type, fn, options] of addDoc.mock.calls.filter(([type]) => ['pointerdown', 'keydown', 'scroll'].includes(type))) {
      expect(removeDoc).toHaveBeenCalledWith(type, fn, options)
    }
    for (const [type, fn] of addWin.mock.calls.filter(([type]) => ['blur', 'resize'].includes(type))) {
      expect(removeWin).toHaveBeenCalledWith(type, fn)
    }
    controller!.configure({ enabled: false })
    expect(open(message).defaultPrevented).toBe(false)
    controller!.configure({ enabled: true })
    expect(open(message).defaultPrevented).toBe(true)
  })

  it('does not execute detached menu rows after replacement, disable, source removal or a missing session', () => {
    const { message, composer } = setup()
    open(message); const replaced = action('compact'); open(message); replaced.click()
    expect(composer.textContent).toBe('')
    const disabled = action('compact'); controller!.configure({ enabled: false }); disabled.click()
    expect(composer.textContent).toBe('')
    expect(document.querySelector('.ag-cs-ctx-toast')).toBeNull()
    controller!.configure({ enabled: true }); open(message)
    const removed = action('compact'); message.remove(); removed.click()
    expect(composer.textContent).toBe('')
    document.querySelector('main')!.append(message); open(message)
    controller!.configure({ hasActiveSession: () => false }); action('compact').click()
    expect(composer.textContent).toBe('')
    expect(document.querySelector('[role="status"]')!.textContent).toContain('No active conversation')
  })

  it('forwards selection for learn and grill-me while compact stays unquoted and commands remain drafts', () => {
    const { message, composer } = setup()
    const write = vi.fn()
    composer.addEventListener('dsh:prism:apply-draft', write)
    message.textContent = 'One\nTwo'; selectText(message)
    for (const command of ['learn', 'grill-me']) {
      open(message); action(command).click()
      expect(composer.textContent).toBe(`/${command} > One\n> Two\n\n`)
      composer.textContent = ''; selectText(message)
    }
    open(message); action('compact').click()
    expect(composer.textContent).toBe('/compact')
    expect(write).toHaveBeenCalledTimes(3)
    composer.textContent = ''; message.textContent = ' '; window.getSelection()!.removeAllRanges()
    open(message); action('learn').click(); expect(composer.textContent).toBe('/learn')
  })

  it('does not use editor, resource-pane or other-conversation selections as conversation quotes', async () => {
    const { message, composer, flow } = setup()
    const copy = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } })
    const other = document.createElement('section'); other.setAttribute('data-chat-flow', '')
    const otherText = document.createElement('p'); otherText.textContent = 'Other session secret'; other.append(otherText)
    const pane = document.createElement('aside'); pane.textContent = 'Resource secret'; flow.append(pane)
    document.body.append(other)
    composer.textContent = 'Private draft'
    for (const selected of [composer, otherText, pane]) {
      selectText(selected); open(message); action('copy').click()
      expect(copy).toHaveBeenLastCalledWith('Native message')
    }
    expect(composer.textContent).toBe('Private draft')
    selectText(message); open(message); action('copy').click()
    expect(copy).toHaveBeenLastCalledWith('Native message')
    await Promise.resolve()
  })

  it('rejects a selection spanning from the transcript into a native resource pane', () => {
    const { message, flow } = setup()
    const aside = document.createElement('aside'); aside.textContent = 'Do not quote'; flow.append(aside)
    const range = document.createRange()
    range.setStart(message.firstChild!, 0); range.setEnd(aside.firstChild!, 3)
    window.getSelection()!.addRange(range)
    open(message); action('plan').click()
    expect(document.querySelector('[contenteditable]')!.textContent).toBe('/plan > Native message\n\n')
  })

  it('rejects a range containing a native control even when both endpoints are ordinary prose', () => {
    const { message } = setup()
    message.innerHTML = 'Start <button>Native control</button> End'
    const range = document.createRange()
    range.setStart(message.firstChild!, 0); range.setEnd(message.lastChild!, 4)
    window.getSelection()!.addRange(range)
    open(message); action('plan').click()
    expect(document.querySelector('[contenteditable]')!.textContent).toBe('/plan > Start  End\n\n')
  })

  it('fences an old menu after navigation even when the native transcript node is reused', () => {
    const { message, composer } = setup()
    const previous = window.location.href
    open(message)
    try {
      window.history.pushState({}, '', '/context-menu-next-session')
      action('plan').click()
      expect(composer.textContent).toBe('')
      expect(document.querySelector('.ag-cs-ctx-menu')).toBeNull()
    } finally { window.history.replaceState({}, '', previous) }
  })

  it('uses only the browser clipboard on an explicit action, preserving selection and drafts on denial', async () => {
    const { message, composer } = setup()
    composer.textContent = 'Keep native draft'
    const exec = vi.fn()
    const clipboard = vi.fn().mockRejectedValue(new Error('Permission denied'))
    const descriptor = Object.getOwnPropertyDescriptor(document, 'execCommand')
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } })
    try {
      selectText(message); const selected = window.getSelection()!.toString()
      open(message); expect(clipboard).not.toHaveBeenCalled()
      action('copy').click(); await Promise.resolve()
      expect(clipboard).toHaveBeenCalledOnce()
      expect(exec).not.toHaveBeenCalled()
      expect(window.getSelection()!.toString()).toBe(selected)
      expect(composer.textContent).toBe('Keep native draft')
      expect(document.querySelector('textarea')).toBeNull()
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
      open(message); action('copy').click(); await Promise.resolve()
      expect(exec).not.toHaveBeenCalled()
    } finally {
      if (descriptor) Object.defineProperty(document, 'execCommand', descriptor)
      else Reflect.deleteProperty(document, 'execCommand')
    }
  })

  it('preserves native drafts and catalog changes, and avoids disabled editors and unrelated configuration textareas', () => {
    const { message, composer, available } = setup()
    composer.textContent = 'Keep draft'; open(message); action('learn').click()
    expect(composer.textContent).toBe('Keep draft')
    composer.textContent = ''; open(message); available.delete('plan'); action('plan').click()
    expect(composer.textContent).toBe('')
    expect(document.querySelector('[role="status"]')!.textContent).toContain('unavailable')
    composer.setAttribute('aria-disabled', 'true'); open(message); action('compact').click()
    expect(composer.textContent).toBe('')
    composer.parentElement!.remove()
    const dialog = document.createElement('div'); dialog.setAttribute('role', 'dialog')
    const config = document.createElement('textarea'); dialog.append(config); document.body.append(dialog)
    open(message); action('compact').click(); expect(config.value).toBe('')
  })

  it('marks localized overlays as plugin owned and cleans toast timers plus only its own DOM', () => {
    vi.useFakeTimers()
    const { message, composer } = setup()
    composer.textContent = 'Keep draft'
    const nativeMenu = document.createElement('div'); nativeMenu.className = 'ag-cs-ctx-menu'; document.body.append(nativeMenu)
    open(message)
    expect(action('plan').parentElement!.getAttribute('translate')).toBe('no')
    expect(action('plan').parentElement!.hasAttribute('data-ag-prism-root')).toBe(true)
    action('plan').click()
    const toast = document.querySelector('[data-testid="prism-ctx-toast"]')!
    expect(toast.getAttribute('aria-live')).toBe('polite')
    expect(toast.getAttribute('translate')).toBe('no')
    expect(vi.getTimerCount()).toBe(1)
    controller!.destroy(); controller!.destroy()
    expect(vi.getTimerCount()).toBe(0)
    expect(nativeMenu.isConnected).toBe(true)
    expect(document.querySelector('[data-testid="prism-ctx-toast"]')).toBeNull()
    expect(open(message).defaultPrevented).toBe(false)
  })

  it('refreshes an open menu locale without losing its captured quote', () => {
    const { message, composer } = setup()
    selectText(message); open(message)
    controller!.configure({ localeCode: 'zh-CN' })
    expect(action('plan').textContent).toContain('选中内容')
    action('plan').click(); expect(composer.textContent).toBe('/plan > Native message\n\n')
  })
})

interface UpstreamController {
  openAt(x: number, y: number, options?: { selectedText?: string }): HTMLElement
  isOpen(): boolean
  getState(): { actions: string[]; activeIndex: number }
  destroy(): void
}

describe.skipIf(!fixturePresent && !requireFixture)('pinned beta.10 context-menu source comparison', () => {
  function upstream() {
    const raw = execFileSync('git', ['-C', fixture, 'show', `${PIN}:context-menu-btw.js`], { encoding: null })
    expect(createHash('sha256').update(raw).digest('hex')).toBe(SHA256)
    expect(raw.equals(readFileSync(resolve(fixture, 'context-menu-btw.js')))).toBe(true)
    const module = { exports: {} as { createContextMenuController(env: object): UpstreamController } }
    runInNewContext(raw.toString('utf8'), { module }, { timeout: 1000 })
    return { raw, create: module.exports.createContextMenuController }
  }

  it('matches upstream control protection and filtered keyboard wrapping through actual controllers', () => {
    const oracle = upstream()
    const { message } = setup()
    controller!.destroy()
    const original = oracle.create({ doc: document, win: window, enabled: true, lang: 'en' })
    try {
      message.parentElement!.setAttribute('data-testid', 'conversation-view')
      const button = document.createElement('button'); message.append(button)
      expect(open(button).defaultPrevented).toBe(false)
      original.openAt(30, 40, { selectedText: 'Native message' })
      const upstreamActions = original.getState().actions
      key('ArrowUp'); expect(original.getState().activeIndex).toBe(upstreamActions.length - 1)
      key('ArrowDown'); expect(original.getState().activeIndex).toBe(0)
      original.destroy()
      controller!.configure({ enabled: true }); open(message)
      expect([...document.querySelectorAll('[data-prism-ctx-action]')].map(el => el.getAttribute('data-prism-ctx-action'))).toEqual(upstreamActions)
      key('ArrowUp'); expect(document.activeElement).toBe(action('grill-me'))
      key('ArrowDown'); expect(document.activeElement).toBe(action('copy'))
    } finally { original.destroy() }
  })

  it('accounts for every original source byte and all 559 lines in continuous hashed sourceFiles segments', () => {
    const { raw } = upstream()
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/context-menu-runtime-review.json'), 'utf8'))
    expect(review.schemaVersion).toBe(1)
    expect(review.upstreamCommit).toBe(PIN)
    expect(review.completeParity).toBe(false)
    expect(review.sourceFiles).toHaveLength(1)
    const file = review.sourceFiles[0]
    expect(file).toMatchObject({ file: 'context-menu-btw.js', sha256: SHA256, bytes: 28477, lines: 559 })
    const lines = raw.toString('utf8').split('\n'); if (lines.at(-1) === '') lines.pop()
    let next = 1
    for (const segment of file.segments) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
      expect(['adapted', 'adapted-with-differences', 'native-owned', 'no-active-consumer', 'partial']).toContain(segment.status)
      expect(segment.behavior.length).toBeGreaterThan(15)
      expect(segment.mapping.length).toBeGreaterThan(50)
      for (const path of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(path)), path).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(560)
  })
})
