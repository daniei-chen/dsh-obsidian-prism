// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import bond from '../src/theme/client/runtime/upstream-mascot-bond-core.cjs'
import i18n from '../src/theme/client/runtime/upstream-mascot-bond-i18n.cjs'
import createUi, { type MascotCodexStageOptions, type MascotCodexUi } from '../src/theme/client/runtime/upstream-mascot-codex-ui.cjs'
import { attachDeferredMascotCodex, watchMascotProgress } from '../src/theme/client/runtime/mascot-codex.ts'

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const SOURCE = 'src/runtime/mascot-codex-ui.js'
const fixture = resolve('.artifacts/upstream-prism-audit')
const cleanups: Array<() => void> = []
function ui() {
  const api = createUi({ bond, i18n })
  cleanups.push(() => api.dispose())
  return api
}
function host() { const el = document.createElement('div'); document.body.append(el); return el }
function click(el: Element | null) { expect(el).not.toBeNull(); (el as HTMLElement).click() }
function key(value: string, target: EventTarget = document.activeElement!, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...extra })
  target.dispatchEvent(event)
  return event
}
async function settle() { for (let n = 0; n < 6; n++) await Promise.resolve() }
function stageOptions() {
  const view = host(), hdrRight = document.createElement('div')
  view.append(hdrRight)
  for (const name of ['frame', 'dock', 'presets']) {
    const el = document.createElement('div'); el.dataset[`agStage${name[0].toUpperCase()}${name.slice(1)}`] = '1'
    el.append(document.createElement('button')); view.append(el)
  }
  const hint = document.createElement('p'); hint.dataset.agStageHint = '1'; hint.textContent = 'Native stage hint'; view.append(hint)
  const options: MascotCodexStageOptions = { doc: document, win: window, view, hdrRight, getLang: () => 'en', api: { setPaused: vi.fn(), sync: vi.fn() } }
  return { ...options, hint }
}
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  document.body.replaceChildren()
  document.getElementById('ag-prism-mascot-codex-css')?.remove()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('Codex dialog focus and live locale', () => {
  it('focuses its close control, wraps Tab in both directions, retains filter focus on sync and restores the opener', () => {
    const opener = document.createElement('button'); document.body.append(opener); opener.focus()
    const api = ui(), handle = api.openCodex({ doc: document })
    const close = handle.dialog!.querySelector<HTMLElement>('[data-ag-codex-modal-close]')!
    const last = handle.dialog!.querySelector<HTMLElement>('[data-ag-codex-pet="whale"]')!
    expect(document.activeElement).toBe(close)
    expect(key('Tab', close, { shiftKey: true }).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(last)
    key('Tab', last); expect(document.activeElement).toBe(close)
    last.focus(); click(last); handle.panel!.sync()
    expect(document.activeElement).toBe(last)
    key('Escape', last)
    expect(document.activeElement).toBe(opener)
    expect(handle.el!.isConnected).toBe(false)
  })

  it('refreshes the dialog heading and accessible labels with the panel without resetting its selected pet', () => {
    let locale = 'en'
    const handle = ui().openCodex({ doc: document, getLang: () => locale })
    handle.panel!.setSelectedPet('cat')
    locale = 'zh-TW'; handle.panel!.sync()
    expect(handle.dialog!.getAttribute('aria-label')).toBe(i18n.t(locale, 'mascotCodexTitle'))
    expect(handle.dialog!.querySelector('h3')!.textContent).toBe(i18n.t(locale, 'mascotCodexTitle'))
    expect(handle.dialog!.querySelector('[data-ag-codex-modal-close]')!.getAttribute('aria-label')).toBe(i18n.t(locale, 'mascotCodexClose'))
    expect(handle.panel!.getSelectedPet()).toBe('cat')
    expect(handle.panel!.el.closest('[data-ag-prism-root]')).not.toBeNull()
    const custom = ui().openCodex({ doc: document, title: 'Native supplied title', getLang: () => locale })
    locale = 'tr'; custom.panel!.sync()
    expect(custom.dialog!.getAttribute('aria-label')).toBe('Native supplied title')
  })

  it('closes only the top Codex, preserves its peer styles, and respects consumed, composing and native-dialog keys', () => {
    const api = ui(), first = api.openCodex({ doc: document }), second = api.openCodex({ doc: document })
    const consumed = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); consumed.preventDefault()
    document.dispatchEvent(consumed)
    expect(second.el!.isConnected).toBe(true)
    key('Escape', document, { isComposing: true }); expect(second.el!.isConnected).toBe(true)
    const native = document.createElement('dialog'), input = document.createElement('input'); native.append(input); document.body.append(native)
    key('Escape', input); expect(second.el!.isConnected).toBe(true)
    key('Escape', second.dialog!)
    expect(second.el!.isConnected).toBe(false)
    expect(first.el!.isConnected).toBe(true)
    expect(document.getElementById(api.STYLE_ID)).not.toBeNull()
    key('Escape', first.dialog!); expect(first.el!.isConnected).toBe(false)
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
  })

  it('dismisses only backdrop clicks and never restores focus over an independently focused native control', () => {
    const opener = document.createElement('button'), native = document.createElement('input'); document.body.append(opener, native); opener.focus()
    const handle = ui().openCodex({ doc: document, onClose: vi.fn() })
    click(handle.dialog!); expect(handle.el!.isConnected).toBe(true)
    native.focus(); click(handle.el!)
    expect(handle.el!.isConnected).toBe(false)
    expect(document.activeElement).toBe(native)
  })
})

describe('Codex instance and host modal ownership', () => {
  it('reads live unsaved records, ignores forged event snapshots, and flushes without disposing the Bond owner', () => {
    const store = bond.createBondStore(window); cleanups.push(() => store.dispose())
    const api = ui(), container = host(), panel = api.mountCodexPanel({ container })!
    store.record('poke', 'cat', 1000)
    expect(localStorage.getItem(bond.STORAGE_KEY)).toBeNull()
    expect(container.querySelector('[data-ag-codex-summary-count]')!.textContent).toBe('1/18')
    expect(container.querySelector('[data-ag-codex-pet="cat"]')!.textContent).toContain('4/30')
    const forged = store.getSnapshot(); forged.pets.whale.xp = 9999
    window.dispatchEvent(new CustomEvent(bond.EVENT_NAME, { detail: { snapshot: forged } }))
    expect(container.querySelector('[data-ag-codex-pet="whale"]')!.textContent).toContain('0/30')
    const render = vi.spyOn(bond, 'readSnapshot')
    panel.dispose(); render.mockClear()
    window.dispatchEvent(new CustomEvent(bond.EVENT_NAME))
    expect(render).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(bond.STORAGE_KEY)!).pets.cat.xp).toBe(4)
    expect(store.record('pet', 'cat', 2000).ok).toBe(true)
  })

  it('disposes only its own factory and shares CSS leases across factories', () => {
    const a = ui(), b = ui(), first = a.openCodex({ doc: document }), second = b.openCodex({ doc: document })
    const unrelated = host(); unrelated.dataset.agMascotCodexModal = '1'
    a.dispose(document)
    expect(first.el!.isConnected).toBe(false)
    expect(second.el!.isConnected).toBe(true)
    expect(unrelated.isConnected).toBe(true)
    expect(document.getElementById(b.STYLE_ID)).not.toBeNull()
    click(second.dialog!.querySelector('[data-ag-codex-pet="cat"]'))
    expect(second.panel!.getSelectedPet()).toBe('cat')
    b.dispose(document)
    expect(document.getElementById(b.STYLE_ID)).toBeNull()
  })

  it('keeps another document alive when disposing a selected document', () => {
    const foreign = document.implementation.createHTMLDocument('peer'), foreignHost = foreign.createElement('div'); foreign.body.append(foreignHost)
    const api = ui(); api.openCodex({ doc: document }); const peer = api.mountCodexPanel({ doc: foreign, win: window, container: foreignHost })!
    api.dispose(document)
    expect(peer.el.isConnected).toBe(true)
    expect(foreign.getElementById(api.STYLE_ID)).not.toBeNull()
    peer.dispose(); expect(foreign.getElementById(api.STYLE_ID)).toBeNull()
  })

  it('releases the panel and update listener when the host openModal throws', () => {
    const api = ui(), removed = vi.spyOn(window, 'removeEventListener')
    expect(() => api.openCodex({ doc: document, openModal() { throw new Error('native modal failed') } })).toThrow('native modal failed')
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
    expect(removed.mock.calls.some(([name]) => name === bond.EVENT_NAME)).toBe(true)
  })

  it('retires a host handle returned after synchronous cancellation exactly once', () => {
    const api = ui(), close = vi.fn(), onClose = vi.fn()
    const handle = api.openCodex({ doc: document, onClose, openModal(options) { options.onCancel(); return { close } } })
    expect(close).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
    handle.close(); handle.dispose(); expect(close).toHaveBeenCalledOnce()
  })

  it('cleans up the host action even if its supplied result callback does not emit onClose', () => {
    let action!: (close?: (result: boolean) => void) => void
    const close = vi.fn(), onClose = vi.fn(), result = vi.fn()
    const handle = ui().openCodex({ doc: document, onClose, openModal(options) { action = options.actions[0].onClick; return { close } } })
    action(result)
    expect(result).toHaveBeenCalledWith(true)
    expect(onClose).toHaveBeenCalledOnce()
    expect(handle.panel!.el.isConnected).toBe(false)
    expect(document.getElementById('ag-prism-mascot-codex-css')).toBeNull()
    action(result); expect(result).toHaveBeenCalledOnce()
  })

  it('cleans a partially rendered panel and stage when initial language resolution throws', () => {
    const api = ui(), container = host(), getLang = () => { throw new Error('locale unavailable') }
    expect(() => api.mountCodexPanel({ container, getLang })).toThrow('locale unavailable')
    expect(container.childElementCount).toBe(0)
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
    const opts = stageOptions()
    expect(() => api.attachToStage({ ...opts, getLang })).toThrow('locale unavailable')
    expect(opts.view.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    expect(opts.hdrRight.childElementCount).toBe(0)
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
  })

  it('supports inline aliases, normalization, close-button cleanup and inert retained controls', () => {
    const api = ui(), container = host(); container.hidden = true
    const onClose = vi.fn(), handle = api.openCodex({ inlineHost: container, selectedPet: 'crab', onClose })
    expect(container.hidden).toBe(false)
    expect(handle.panel!.getSelectedPet()).toBe('clawd')
    const filter = container.querySelector('[data-ag-codex-pet="cat"]')!
    click(container.querySelector('[data-ag-codex-close]'))
    expect(onClose).toHaveBeenCalledOnce()
    click(filter); handle.panel!.setSelectedPet('cat'); handle.panel!.sync(); handle.close()
    expect(handle.panel!.getSelectedPet()).toBe('clawd')
    expect(onClose).toHaveBeenCalledOnce()
    expect(container.childElementCount).toBe(0)
  })
})

describe('Codex stage switching and deferred loading', () => {
  it('preserves current native visibility/hint, restores hidden focus, and does not reset an already open controller', () => {
    const opts = stageOptions(), controller = ui().attachToStage(opts)!
    controller.onOpen(); controller.onOpen()
    const dock = opts.view.querySelector<HTMLElement>('[data-ag-stage-dock]')!, frame = opts.view.querySelector<HTMLElement>('[data-ag-stage-frame]')!
    dock.style.setProperty('display', 'grid', 'important'); dock.hidden = true
    frame.querySelector('button')!.focus()
    controller.showCodex()
    expect(document.activeElement).toBe(opts.hdrRight.querySelector('[data-ag-stage-codex-toggle]'))
    click(opts.view.querySelector('[data-ag-codex-pet="cat"]')); controller.onOpen()
    expect(controller.getMode()).toBe('codex')
    expect(opts.view.querySelector('[data-ag-mascot-codex-view]')!.getAttribute('data-ag-codex-filter-pet')).toBe('cat')
    click(opts.hdrRight.querySelector('[data-ag-stage-codex-toggle]'))
    expect(dock.hidden).toBe(true)
    expect(dock.style.getPropertyValue('display')).toBe('grid')
    expect(dock.style.getPropertyPriority('display')).toBe('important')
    expect(opts.hint.textContent).toBe('Native stage hint')
    expect(opts.api.setPaused).toHaveBeenNthCalledWith(1, true)
    expect(opts.api.setPaused).toHaveBeenLastCalledWith(false)
    controller.dispose(); controller.onClose()
    expect(opts.api.setPaused).toHaveBeenCalledTimes(2)
  })

  it('leases and removes stage CSS in its shadow root', () => {
    const opts = stageOptions(), shell = host(), shadow = shell.attachShadow({ mode: 'open' }); shadow.append(opts.view)
    const api = ui(), controller = api.attachToStage(opts)!
    expect(shadow.querySelector(`#${api.STYLE_ID}`)).not.toBeNull()
    controller.dispose(); expect(shadow.querySelector(`#${api.STYLE_ID}`)).toBeNull()
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
  })

  it('shows the highest level and discovered entries across stores without mounting the Codex or keeping stale listeners', () => {
    const update = vi.fn()
    const stop = watchMascotProgress(window, update)
    try {
      expect(update).toHaveBeenLastCalledWith('Lv.1 · 0/18')
      localStorage.setItem(bond.STORAGE_KEY, JSON.stringify({v:1,pets:{cat:{xp:90},whale:{xp:30}},codex:{poke:{n:1,p:['cat']}}}))
      window.dispatchEvent(new StorageEvent('storage', {key:bond.STORAGE_KEY}))
      expect(update).toHaveBeenLastCalledWith('Lv.3 · 1/18')
      const store = bond.createBondStore(window)
      cleanups.push(() => store.dispose())
      store.record('feed_donut', 'whale')
      expect(update).toHaveBeenLastCalledWith('Lv.3 · 2/18')
      expect(document.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    } finally { stop() }
    update.mockClear()
    window.dispatchEvent(new Event(bond.EVENT_NAME))
    window.dispatchEvent(new StorageEvent('storage', {key:bond.STORAGE_KEY}))
    expect(update).not.toHaveBeenCalled()
  })

  it('opens the direct settings shortcut once, transferring focus after the lazy mount', async () => {
    const opts = stageOptions(), api = ui(), loadCodex = vi.fn(async () => api)
    const deferred = attachDeferredMascotCodex({ ...opts, loadCodex })
    cleanups.push(() => deferred.dispose())
    deferred.onOpen()
    expect(loadCodex).not.toHaveBeenCalled()
    deferred.openCodex(); deferred.openCodex(); await settle()
    expect(loadCodex).toHaveBeenCalledOnce()
    expect(opts.view.getAttribute('data-ag-stage-mode')).toBe('codex')
    expect(document.activeElement).toBe(opts.hdrRight.querySelector('[data-ag-stage-codex-toggle]'))
  })

  it('hands keyboard focus from the deferred launcher to the loaded toggle and never steals moved focus', async () => {
    const opts = stageOptions(), api = ui(); let done!: (api: MascotCodexUi) => void
    const deferred = attachDeferredMascotCodex({ ...opts, loadCodex: () => new Promise(resolve => { done = resolve }) }); cleanups.push(() => deferred.dispose())
    deferred.onOpen()
    const launch = opts.hdrRight.querySelector<HTMLElement>('[data-ag-stage-codex-load]')!; launch.focus(); click(launch)
    done(api); await settle()
    expect(document.activeElement).toBe(opts.hdrRight.querySelector('[data-ag-stage-codex-toggle]'))
    deferred.onClose(); deferred.onOpen()
    const input = document.createElement('input'); document.body.append(input)
    launch.focus(); click(launch); input.focus(); await settle()
    expect(document.activeElement).toBe(input)
  })

  it('rolls back a failed activation and permits an explicit retry', async () => {
    const opts = stageOptions(), dispose = vi.fn(), showCodex = vi.fn(() => { throw new Error('activation failed') })
    const broken = { attachToStage: () => ({ dispose, onOpen: vi.fn(), showCodex }) } as unknown as MascotCodexUi
    const api = ui(), load = vi.fn().mockResolvedValueOnce(broken).mockResolvedValueOnce(api)
    const deferred = attachDeferredMascotCodex({ ...opts, loadCodex: load }); cleanups.push(() => deferred.dispose()); deferred.onOpen()
    const launch = opts.hdrRight.querySelector<HTMLButtonElement>('[data-ag-stage-codex-load]')!
    click(launch); await settle()
    expect(dispose).toHaveBeenCalledOnce(); expect(launch.hidden).toBe(false); expect(launch.disabled).toBe(false)
    click(launch); await settle()
    expect(load).toHaveBeenCalledTimes(2)
    expect(opts.view.getAttribute('data-ag-stage-mode')).toBe('codex')
  })

  it('cancels an unresolved load on close, reuses it on reopen and retries rejected chunks only on click', async () => {
    const opts = stageOptions(), api = ui(); let done!: (value: MascotCodexUi) => void
    const load = vi.fn(() => new Promise<MascotCodexUi>(resolve => { done = resolve }))
    const deferred = attachDeferredMascotCodex({ ...opts, loadCodex: load }); cleanups.push(() => deferred.dispose()); deferred.onOpen()
    const launch = opts.hdrRight.querySelector<HTMLElement>('[data-ag-stage-codex-load]')!
    click(launch); deferred.onClose(); done(api); await settle()
    expect(opts.view.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    deferred.onOpen(); click(launch); await settle(); expect(load).toHaveBeenCalledOnce()
    deferred.dispose(); expect(opts.view.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    const retry = vi.fn().mockRejectedValueOnce(new Error('chunk failed')).mockResolvedValueOnce(api)
    const next = attachDeferredMascotCodex({ ...opts, loadCodex: retry }); cleanups.push(() => next.dispose()); next.onOpen()
    click(opts.hdrRight.querySelector('[data-ag-stage-codex-load]')); await settle()
    expect(retry).toHaveBeenCalledOnce()
    click(opts.hdrRight.querySelector('[data-ag-stage-codex-load]')); await settle()
    expect(retry).toHaveBeenCalledTimes(2)
  })

  it('has no animation/timer loop, and releases every owned update, filter and close listener on stage disposal', async () => {
    vi.useFakeTimers()
    try {
      vi.advanceTimersByTime(0)
      const raf = vi.spyOn(window, 'requestAnimationFrame'), opts = stageOptions(), api = ui()
      const deferred = attachDeferredMascotCodex({ ...opts, loadCodex: async () => api }); cleanups.push(() => deferred.dispose())
      deferred.onOpen(); click(opts.hdrRight.querySelector('[data-ag-stage-codex-load]')); await settle()
      const toggle = opts.hdrRight.querySelector('[data-ag-stage-codex-toggle]')!, filter = opts.view.querySelector('[data-ag-codex-pet="cat"]')!
      const remove = vi.spyOn(window, 'removeEventListener')
      deferred.dispose(); click(toggle); click(filter)
      expect(opts.view.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
      expect(remove.mock.calls.filter(([name]) => name === bond.EVENT_NAME).length).toBeGreaterThanOrEqual(2)
      expect(raf).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })
})

describe('pinned Codex source oracle and continuous review evidence', () => {
  const raw = execFileSync('git', ['-C', fixture, 'show', `${PIN}:${SOURCE}`], { encoding: null })
  const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

  it.each(i18n.LOCALES)('matches pinned panel content, filters, progress and secrets in %s', locale => {
    const snapshot = bond.readSnapshot(null, { storage: null })
    snapshot.pets.cat.xp = 90; snapshot.pets.whale.xp = 360
    snapshot.codex.poke = { n: 3, p: ['cat', 'whale'] }; snapshot.codex.chroma_cat = { n: 1, p: ['cat'] }
    const deps = { bond: { ...bond, readSnapshot: () => snapshot }, i18n }
    const native = createUi(deps); cleanups.push(() => native.dispose())
    const module = { exports: {} as MascotCodexUi }
    runInNewContext(raw.toString('utf8'), { module, window: {}, __agPrismMascotBond: deps.bond, __agPrismMascotBondI18n: i18n })
    const expectedDoc = document.implementation.createHTMLDocument('pinned Codex'), expectedHost = expectedDoc.createElement('div'); expectedDoc.body.append(expectedHost)
    const upstream = module.exports; cleanups.push(() => upstream.dispose(expectedDoc))
    const actual = native.mountCodexPanel({ doc: document, container: host(), getLang: () => locale })!
    const expected = upstream.mountCodexPanel({ doc: expectedDoc, win: window, container: expectedHost, getLang: () => locale })!
    for (const selected of ['all', 'cat', 'whale', 'crab', 'unknown']) {
      actual.setSelectedPet(selected); expected.setSelectedPet(selected)
      expect(actual.el.textContent).toBe(expected.el.textContent)
      for (const selector of ['[data-ag-codex-entry]', '[data-ag-codex-entry-sp]', '[data-ag-codex-pet]']) {
        const state = (el: HTMLElement) => [...el.querySelectorAll(selector)].map(node => [node.getAttribute('data-discovered'), node.getAttribute('data-unlocked'), node.getAttribute('aria-pressed')])
        expect(state(actual.el)).toEqual(state(expected.el))
      }
      expect([...actual.el.querySelectorAll<HTMLElement>('.ag-cs-codex-bar-fill')].map(el => el.style.width)).toEqual(['0%', '0%', '0%', '100%'])
    }
    expect(document.getElementById(native.STYLE_ID)!.textContent).toBe(expectedDoc.getElementById(native.STYLE_ID)!.textContent)
    delete snapshot.codex.chroma_cat
    actual.setSelectedPet('cat'); expected.setSelectedPet('cat')
    expect(actual.el.textContent).toBe(expected.el.textContent)
    expect(actual.el.querySelector('[data-ag-codex-entry="chroma_cat"]')!.textContent).toContain('???')
  })

  it('accounts for all 688 original lines and exact Git blob bytes without treating review as full parity', () => {
    const review = JSON.parse(readFileSync('docs/upstream-evidence/mascot-codex-runtime-review.json', 'utf8'))
    expect(readFileSync(resolve(fixture, SOURCE)).equals(raw)).toBe(true)
    expect(review.upstreamCommit).toBe(PIN); expect(review.completeParity).toBe(false)
    expect(review.sourceFiles).toHaveLength(1)
    const file = review.sourceFiles[0], lines = raw.toString('utf8').split('\n'); if (lines.at(-1) === '') lines.pop()
    expect(file.file).toBe(SOURCE); expect(file.bytes).toBe(raw.length); expect(file.lines).toBe(688); expect(lines).toHaveLength(688)
    expect(file.sha256).toBe(hash(raw))
    let next = 1
    for (const segment of file.segments) {
      expect(segment.startLine).toBe(next); expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(hash(lines.slice(segment.startLine - 1, segment.endLine).join('\n')))
      expect(segment.status).toBeTruthy(); expect(segment.mapping.length).toBeGreaterThan(25)
      expect(segment.nativeFiles.length).toBeGreaterThan(0)
      for (const path of segment.nativeFiles) expect(readFileSync(path).length).toBeGreaterThan(0)
      next = segment.endLine + 1
    }
    expect(next).toBe(689)
  })
})
