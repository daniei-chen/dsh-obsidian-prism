// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism behavior; native regression review added 2026-12-12.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import strict from '../src/theme/client/runtime/adaptation-upstream/strict-input-focus.cjs'

const releases: (() => void)[] = []
const originalFocus = HTMLElement.prototype.focus
function setup(api = strict, native = true) {
  document.body.innerHTML = `<div ${native ? 'data-composer-card' : 'data-testid="composer-editor"'}>
    <div data-lexical-editor="true" contenteditable="true" tabindex="0"></div>
    <button data-composer-submit type="submit">Send</button><button id="aux">Attach</button>
  </div><button id="outside">Outside</button><input id="search">`
  let now = 10_000
  const editor = document.querySelector<HTMLElement>('[contenteditable]')!
  const card = editor.parentElement!
  const outside = document.querySelector<HTMLButtonElement>('#outside')!
  const guard = api.mountStrictInputFocus({ doc: document, win: window, now: () => now })
  releases.push(() => guard.destroy())
  const pointer = (element: Element) => element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  const focusEditor = () => { pointer(editor); editor.focus(); expect(document.activeElement).toBe(editor) }
  const key = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })
    editor.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  }
  return { editor, card, outside, guard, pointer, focusEditor, key, advance: (ms: number) => { now += ms } }
}
afterEach(() => {
  for (const release of releases.splice(0).reverse()) release()
  expect(HTMLElement.prototype.focus).toBe(originalFocus)
  document.body.replaceChildren()
  document.documentElement.classList.remove('no-transitions')
  vi.useRealTimers(); vi.restoreAllMocks()
})

describe('strict focus over native editor ownership', () => {
  it.each(['<div role="menu"></div>', '<div role="listbox"><div role="option">Model</div></div>',
    '<div data-composer-card><div data-composer-suggestions></div></div>',
    '<div hidden><div data-composer-suggestions></div></div>'])('keeps post-send protection with unrelated or hidden UI: %s', markup => {
    const state = setup()
    document.body.insertAdjacentHTML('beforeend', markup)
    state.focusEditor(); state.key()
    expect(state.guard.getStats().postSendBlocking).toBe(true)
    state.editor.blur(); state.editor.focus()
    expect(document.activeElement).not.toBe(state.editor)
  })

  it('does not treat a hidden native suggestion list inside the current card as open', () => {
    const state = setup()
    state.card.insertAdjacentHTML('beforeend', '<div hidden><div data-composer-suggestions></div></div>')
    state.focusEditor(); state.key()
    expect(state.guard.getStats().postSendBlocking).toBe(true)
  })

  it('leaves Enter and refocus to the visible native suggestion owner', () => {
    const state = setup()
    state.card.insertAdjacentHTML('beforeend', '<div data-composer-suggestions role="listbox"><div role="option">Command</div></div>')
    state.focusEditor(); state.key()
    expect(state.guard.getStats().postSendBlocking).toBe(false)
    state.editor.focus(); expect(document.activeElement).toBe(state.editor)
  })

  it('recognizes an explicitly linked portal suggestion list', () => {
    const state = setup()
    document.body.insertAdjacentHTML('beforeend', '<div id="commands" data-composer-suggestions role="listbox"></div>')
    state.editor.setAttribute('aria-controls', 'commands')
    state.focusEditor(); state.key()
    expect(state.guard.getStats().postSendBlocking).toBe(false)
  })

  it('preserves the actual rc.5 overlay listbox and breadcrumb refocus contract', () => {
    const state = setup()
    state.card.insertAdjacentHTML('afterbegin', '<div data-composer-overlay><div data-trigger-menu><nav><button id="crumb">Back</button></nav><div role="listbox" aria-activedescendant="dsh-slash-option-command-0"><button id="dsh-slash-option-command-0" role="option">Command</button></div></div></div>')
    state.focusEditor(); state.key()
    expect(state.guard.getStats().postSendBlocking).toBe(false)
    state.advance(1001)
    state.pointer(state.card.querySelector('#crumb')!)
    state.editor.blur(); state.editor.focus()
    expect(document.activeElement).toBe(state.editor)
  })

  it('distinguishes the native Stop control from Send', () => {
    const state = setup()
    const submit = state.card.querySelector('button')!
    submit.setAttribute('data-composer-stop', '')
    state.focusEditor(); state.pointer(submit)
    expect(state.guard.getStats().postSendBlocking).toBe(false)
    submit.removeAttribute('data-composer-stop')
    state.focusEditor(); state.pointer(submit)
    expect(state.guard.getStats().postSendBlocking).toBe(true)
  })

  it('preserves native input/composition events, modified Enter and ordinary settings inputs', () => {
    const state = setup()
    state.focusEditor()
    state.editor.textContent = '原生草稿'
    for (const type of ['beforeinput', 'input', 'compositionstart']) {
      const event = new Event(type, { bubbles: true, cancelable: true })
      state.editor.dispatchEvent(event); expect(event.defaultPrevented).toBe(false)
    }
    state.key(); expect(state.guard.getStats().postSendBlocking).toBe(false)
    state.editor.dispatchEvent(new Event('compositionend', { bubbles: true }))
    state.key({ shiftKey: true }); state.key({ isComposing: true }); state.key({ keyCode: 229 })
    expect(state.guard.getStats().postSendBlocking).toBe(false)
    expect(state.editor.textContent).toBe('原生草稿')
    const search = document.querySelector<HTMLInputElement>('#search')!
    search.focus(); expect(document.activeElement).toBe(search)
  })

  it('supports native Tab navigation, shortcut focus and one-use enhancer return without broad authorization', () => {
    const state = setup()
    state.outside.focus(); state.editor.focus(); expect(document.activeElement).toBe(state.outside)
    state.key({ key: 'Tab' })
    // The browser's default Tab focus does not call the patched JS method.
    originalFocus.call(state.editor)
    expect(document.activeElement).toBe(state.editor)
    state.pointer(state.outside); state.outside.focus()
    state.key({ key: 'k', ctrlKey: true }); state.editor.focus()
    expect(document.activeElement).toBe(state.editor)
    state.key(); expect(state.guard.allowReturnFocus(state.editor, 120)).toBe(true)
    state.editor.blur(); state.editor.focus(); expect(document.activeElement).toBe(state.editor)
    state.advance(1001); state.editor.blur(); state.editor.focus()
    expect(document.activeElement).not.toBe(state.editor)
  })

  it('contains pointer grants within the intended composer and restores listeners/prototypes across remount', () => {
    const state = setup()
    document.body.insertAdjacentHTML('beforeend', '<div data-composer-card><textarea></textarea></div>')
    const second = document.querySelector('textarea')!
    state.pointer(state.editor); second.focus(); expect(document.activeElement).not.toBe(second)
    state.editor.focus(); expect(document.activeElement).toBe(state.editor)
    const next = strict.mountStrictInputFocus({ doc: document, win: window })
    releases.push(() => next.destroy())
    expect(state.guard.getStats()).toMatchObject({ destroyed: true, activeListeners: 0, patchedPrototypes: 0 })
    next.setEnabled(false)
    expect(next.getStats()).toMatchObject({ enabled: false, activeListeners: 0, patchedPrototypes: 0 })
    expect(HTMLElement.prototype.focus).toBe(originalFocus)
    second.focus(); expect(document.activeElement).toBe(second)
  })
})

const fixtureRoot = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const fixturePresent = ['strict-input-focus.js', 'theme-toggle.js'].every(file => existsSync(resolve(fixtureRoot, 'src/runtime', file)))
const fixtureRequired = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const sourceHashes = {
  'strict-input-focus.js': '92f8aad0d1304b25c6b726958889fd62eefe62f77b2a2ffd1035815c532cf469',
  'theme-toggle.js': 'e6c2e15a46a38651831dc62f443ec84237e3895ade9327d16d070eeace0de922',
}
describe.skipIf(!fixturePresent && !fixtureRequired)('pinned focus/theme complete source denominator and behavioral oracle', () => {
  let upstream: typeof strict
  beforeAll(() => {
    if (!fixturePresent) throw new Error('Pinned focus/theme source fixture required')
    for (const [file, hash] of Object.entries(sourceHashes)) {
      expect(createHash('sha256').update(readFileSync(resolve(fixtureRoot, 'src/runtime', file))).digest('hex')).toBe(hash)
    }
    const module = { exports: {} }
    runInNewContext(readFileSync(resolve(fixtureRoot, 'src/runtime/strict-input-focus.js'), 'utf8'), { module }, { timeout: 1000 })
    upstream = module.exports as typeof strict
  })

  it('covers all 226 + 253 exact pinned source lines with disjoint continuous hashed evidence', () => {
    const review = JSON.parse(readFileSync(resolve('docs/upstream-evidence/focus-theme-runtime-review.json'), 'utf8'))
    expect(review.upstreamCommit).toBe('6a8919dd41ee5db907692d79cbf7094f18787456')
    expect(review.completeParity).toBe(false)
    expect(review.sourceFiles.map((file: { file: string }) => file.file)).toEqual(['src/runtime/strict-input-focus.js', 'src/runtime/theme-toggle.js'])
    for (const record of review.sourceFiles) {
      const buffer = readFileSync(resolve(fixtureRoot, record.file))
      expect(buffer.byteLength).toBe(record.bytes)
      expect(createHash('sha256').update(buffer).digest('hex')).toBe(record.sha256)
      const lines = buffer.toString('utf8').split('\n')
      if (lines.at(-1) === '') lines.pop()
      expect(lines.length).toBe(record.file.endsWith('strict-input-focus.js') ? 226 : 253)
      expect(record.lines).toBe(lines.length)
      let next = 1
      for (const segment of record.segments) {
        expect(segment.startLine).toBe(next)
        expect(segment.endLine).toBeGreaterThanOrEqual(next)
        expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
        expect(segment.mapping.length).toBeGreaterThan(50)
        expect(segment.behavior.length).toBeGreaterThan(15)
        for (const file of [...segment.nativeFiles, ...segment.tests]) expect(existsSync(resolve(file)), file).toBe(true)
        next = segment.endLine + 1
      }
      expect(next).toBe(lines.length + 1)
    }
  })

  it.each(['native', 'upstream'] as const)('preserves upstream gesture, send, composition and disable contracts with %s functions', owner => {
    const state = setup(owner === 'upstream' ? upstream : strict, false)
    state.outside.focus(); state.editor.focus(); expect(document.activeElement).toBe(state.outside)
    state.focusEditor(); state.key({ isComposing: true })
    expect(state.guard.getStats().postSendBlocking).toBe(false)
    state.key(); expect(state.guard.getStats().postSendBlocking).toBe(true)
    state.editor.blur(); state.editor.focus(); expect(document.activeElement).not.toBe(state.editor)
    state.guard.setEnabled(false); state.editor.focus(); expect(document.activeElement).toBe(state.editor)
  })

  it.each(['native', 'upstream'] as const)('does not infer slash completion from a foreign model listbox using %s functions', owner => {
    const state = setup(owner === 'upstream' ? upstream : strict, false)
    document.body.insertAdjacentHTML('beforeend', '<div role="listbox"><div role="option">Model</div></div>')
    state.focusEditor(); state.key()
    expect(state.guard.getStats().postSendBlocking).toBe(true)
  })

  it('executes the actual upstream 360ms circular reveal and 900ms cleanup bound', async () => {
    vi.useFakeTimers()
    const module = { exports: {} as { createThemeToggleController: (ctx: Record<string, unknown>) => { dispose(): void } } }
    runInNewContext(readFileSync(resolve(fixtureRoot, 'src/runtime/theme-toggle.js'), 'utf8'),
      { module, setTimeout, clearTimeout, CustomEvent }, { timeout: 1000 })
    const config = { themeOverride: 'light', performanceMode: 'balanced' }
    const win = { innerWidth: 1024, innerHeight: 768, dispatchEvent: vi.fn(), matchMedia: () => ({ matches: false }) } as Record<string, any>
    const animate = vi.fn()
    Object.defineProperty(document.documentElement, 'animate', { configurable: true, value: animate })
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: (update: () => void) => {
      update()
      return { ready: Promise.resolve(), finished: new Promise(() => {}) }
    } })
    const controller = module.exports.createThemeToggleController({ W: win, D: document, gC: () => config,
      sO: (value: string) => { config.themeOverride = value }, gL: () => 'en', isD: () => false, mR: () => false,
      aR: vi.fn(), eO: vi.fn(), oT: vi.fn(), gM: (fn: () => void) => fn(), sA: (el: Element, key: string, value: string) => el.setAttribute(key, value) })
    try {
      win.__agPrismToggleTheme('dark', 20, 30)
      await Promise.resolve()
      expect(config.themeOverride).toBe('dark')
      expect(animate).toHaveBeenCalledWith({ clipPath: ['circle(0px at 20px 30px)',
        `circle(${Math.hypot(1004, 738)}px at 20px 30px)`] }, {
        duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)',
      })
      await vi.advanceTimersByTimeAsync(899)
      expect(document.documentElement.classList.contains('no-transitions')).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(document.documentElement.classList.contains('no-transitions')).toBe(false)
    } finally {
      controller.dispose()
      delete (document as Partial<Document>).startViewTransition
      delete (document.documentElement as Partial<HTMLElement>).animate
      vi.clearAllTimers()
    }
  })
})
