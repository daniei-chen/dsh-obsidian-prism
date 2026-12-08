// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import bond from '../src/theme/client/runtime/upstream-mascot-bond-core.cjs'
import i18n from '../src/theme/client/runtime/upstream-mascot-bond-i18n.cjs'
import createMascotCodexUi, { type MascotCodexUi } from '../src/theme/client/runtime/upstream-mascot-codex-ui.cjs'
import { create } from '../src/theme/client/deferred/mascot-codex.ts'
import { createMascotCastingStage, mountDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'

const cleanup: Array<() => void> = []
let clock = 1000
beforeEach(() => {
  vi.useFakeTimers()
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 760, height: 100, left: 0, top: 500, right: 760, bottom: 600 } as DOMRect)
  localStorage.clear()
  vi.advanceTimersByTime(0) // Dispatch jsdom's native StorageEvent from clear().
})
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  document.getElementById('ag-prism-mascot-codex-css')?.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function ui() {
  const value = createMascotCodexUi({ bond, i18n })
  cleanup.push(() => value.dispose(document))
  return value
}
function liveRig() {
  const host = document.createElement('div'); document.body.append(host)
  const rig = mountDualMascotStage(host, { mascot: 'quad-minis', reducedMotion: true, keyboardAccess: true })!
  cleanup.push(() => rig.destroy())
  return rig
}
function castingStage(load = vi.fn(async dependencies => create(dependencies)), reducedMotion = true) {
  const host = document.createElement('div'), settings = document.createElement('div')
  host.append(settings); document.body.append(host)
  let locale = 'en'
  const stage = createMascotCastingStage({
    doc: document, sec: host, foldBody: host, getMainBlocks: () => [settings], getLang: () => locale,
    uiText: () => ({}), getCurMascot: () => 'quad-minis', setMascotValue() {}, isLightThemeNow: () => true,
    isReducedMotion: () => reducedMotion, syncRoot() {}, BTN: '', loadCodex: load,
  })
  cleanup.push(() => stage.dispose())
  return { stage, host, settings, load, setLocale(value: string) { locale = value; stage.refresh() } }
}
function click(el: Element | null) { expect(el).not.toBeNull(); (el as HTMLElement).click() }
async function settle() { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }
function entry(el: Element, id: string) { return el.querySelector(`[data-ag-codex-entry="${id}"]`)! }
function expectNoOwnedTimers() {
  // jsdom StorageImpl.setItem schedules its native StorageEvent with setTimeout(0).
  // Dispatch that browser task; do not advance the 2500ms save or any 16ms frame.
  vi.advanceTimersByTime(0)
  expect(vi.getTimerCount()).toBe(0)
}

describe('the original Codex UI reflects real stage records', () => {
  it('shows unsaved XP immediately, filters each pet correctly, masks the cat secret and ignores forged update details', () => {
    const rig = liveRig(), api = ui(), host = document.createElement('div')
    document.body.append(host)
    const panel = api.mountCodexPanel({ doc: document, win: window, container: host, getLang: () => 'en' })!
    expect(host.querySelectorAll('[data-ag-codex-entry]')).toHaveLength(18)
    expect(host.querySelector('[data-ag-codex-summary-count]')?.textContent).toBe('0/18')
    expect(entry(host, 'chroma_cat').textContent).toContain('???')
    rig.poke('cat')
    expect(localStorage.getItem(bond.STORAGE_KEY)).toBeNull()
    expect(entry(host, 'poke').getAttribute('data-discovered')).toBe('1')
    expect(host.querySelector('[data-ag-codex-pet="cat"]')?.textContent).toContain('4/30')
    click(host.querySelector('[data-ag-codex-pet="whale"]'))
    expect(host.querySelectorAll('[data-ag-codex-entry]')).toHaveLength(17)
    expect(entry(host, 'poke').getAttribute('data-discovered')).toBe('0')
    expect(host.querySelector('[data-ag-codex-summary-count]')?.textContent).toBe('0/17')
    rig.poke('whale')
    expect(host.querySelector('[data-ag-codex-summary-count]')?.textContent).toBe('1/17')
    click(host.querySelector('[data-ag-codex-pet="cat"]'))
    expect(panel.getSelectedPet()).toBe('cat')
    expect(host.querySelectorAll('[data-ag-codex-entry]')).toHaveLength(18)
    expect(entry(host, 'poke').querySelector('.ag-cs-codex-entry-pill')?.textContent).toBe('×2')
    rig.notify('model-shift'); rig.notify('code-copied'); rig.stackOnto('whale', 'cat')
    for (let i = 0; i < 4; i++) { clock += 100; rig.poke('cat') }
    expect(entry(host, 'chroma_cat').getAttribute('data-discovered')).toBe('1')
    expect(entry(host, 'chroma_cat').textContent).toContain(i18n.t('en', 'mc_chroma_cat_t'))
    expect(entry(host, 'chroma_cat').textContent).not.toContain('???')
    click(host.querySelector('[data-ag-codex-filter="all"]'))
    const forged = bond.readSnapshot(window)
    forged.pets.dragon.xp = 9999
    window.dispatchEvent(new CustomEvent(bond.EVENT_NAME, { detail: { snapshot: forged } }))
    expect(host.querySelector('[data-ag-codex-pet="dragon"]')?.textContent).toContain('0/30')
  })

  it.each(i18n.LOCALES)('renders all catalog and level labels in the original %s locale', locale => {
    const api = ui(), host = document.createElement('div')
    document.body.append(host)
    const panel = api.mountCodexPanel({ doc: document, win: window, container: host, getLang: () => locale })!
    expect(host.querySelector('[data-ag-codex-filter="all"]')?.textContent).toBe(i18n.t(locale, 'mascotCodexAllPets'))
    expect(host.querySelector('[data-ag-codex-pet="cat"]')?.textContent).toContain(i18n.t(locale, 'mascotBondLv1'))
    for (const item of bond.CODEX_CATALOG.filter(item => !item.secret)) {
      expect(entry(host, item.id).textContent).toContain(i18n.t(locale, item.titleKey))
      expect(entry(host, item.id).textContent).toContain(i18n.t(locale, item.hintKey))
    }
    for (const key of Object.keys(i18n.TABLE)) {
      expect(i18n.t(locale, key)).toBeTruthy()
      expect(i18n.t(locale, key)).not.toBe(key)
      if (!locale.startsWith('zh') && locale !== 'ja') expect(i18n.t(locale, key)).not.toMatch(/[\u3400-\u9fff]/u)
    }
    panel.dispose()
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
    expectNoOwnedTimers()
  })

  it('keeps regional language normalization without touching native global locale data', () => {
    expect(['zh_HK', 'zh-Hant-TW', 'zh-MO'].map(i18n.normalizeLocale)).toEqual(['zh-TW', 'zh-TW', 'zh-TW'])
    expect(['zh-Hans-CN', 'yue-HK'].map(i18n.normalizeLocale)).toEqual(['zh-CN', 'zh-CN'])
    expect(i18n.normalizeLocale('türkçe')).toBe('tr')
    expect(i18n.normalizeLocale('fr-CA')).toBe('fr')
    expect(i18n.normalizeLocale('unknown')).toBe('en')
  })

  it('mounts inside a shadow root, shares styles safely and releases update/close/filter listeners', () => {
    const rig = liveRig(), api = ui(), shell = document.createElement('div')
    document.body.append(shell)
    const shadow = shell.attachShadow({ mode: 'open' }), host = document.createElement('div')
    shadow.append(host)
    const closed = vi.fn(), panel = api.mountCodexPanel({ doc: document, win: window, container: host, onClose: closed })!
    const peer = document.createElement('div'); document.body.append(peer)
    const second = api.mountCodexPanel({ container: peer })!
    expect(shadow.querySelector(`#${api.STYLE_ID}`)).not.toBeNull()
    const filter = host.querySelector('[data-ag-codex-pet="whale"]')!
    const removeWin = vi.spyOn(window, 'removeEventListener')
    rig.poke('cat')
    expect(localStorage.getItem(bond.STORAGE_KEY)).toBeNull()
    panel.dispose()
    expect(localStorage.getItem(bond.STORAGE_KEY)).not.toBeNull()
    click(filter)
    expect(panel.getSelectedPet()).toBeNull()
    expect(removeWin.mock.calls.some(([type]) => type === bond.EVENT_NAME)).toBe(true)
    expect(shadow.querySelector(`#${api.STYLE_ID}`)).toBeNull()
    expect(document.getElementById(api.STYLE_ID)).not.toBeNull()
    second.dispose()
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
    expectNoOwnedTimers()
  })

  it('closes the standalone dialog by Escape, flushes its live store, and releases its style and key listener', () => {
    const rig = liveRig(), api = ui(), onClose = vi.fn()
    const handle = api.openCodex({ doc: document, win: window, getLang: () => 'zh-CN', onClose })
    expect(handle.dialog?.getAttribute('aria-label')).toBe(i18n.t('zh-CN', 'mascotCodexTitle'))
    rig.poke('cat')
    const removeDoc = vi.spyOn(document, 'removeEventListener')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(handle.el?.isConnected).toBe(false)
    expect(document.getElementById(api.STYLE_ID)).toBeNull()
    expect(removeDoc.mock.calls.some(([type]) => type === 'keydown')).toBe(true)
    expect(JSON.parse(localStorage.getItem(bond.STORAGE_KEY)!).pets.cat.xp).toBe(4)
    expectNoOwnedTimers()
    handle.close(); expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('settings CastingStage defers the panel and owns its lifecycle', () => {
  it('loads on click with resident dependencies, pauses the stage, shows real statistics and resumes on return', async () => {
    const rig = liveRig(), { stage, host, load, setLocale } = castingStage()
    expect(load).not.toHaveBeenCalled()
    stage.open()
    const launch = host.querySelector('[data-ag-stage-codex-load]')!
    rig.poke('cat')
    expect(launch.textContent).toContain('1/18')
    click(launch); await settle()
    expect(load).toHaveBeenCalledOnce()
    expect(load.mock.calls[0][0]).toEqual({ bond, i18n })
    expect(stage.el.getAttribute('data-ag-stage-mode')).toBe('codex')
    expect(host.querySelector('[data-ag-stage-frame]')?.hasAttribute('hidden')).toBe(true)
    expect(host.querySelector('[data-ag-codex-pet="cat"]')?.textContent).toContain('4/30')
    expect([stage.canvas.width, stage.canvas.height]).toEqual([0, 0])
    rig.notify('files-changed')
    expect(entry(host, 'files_changed').getAttribute('data-discovered')).toBe('1')
    setLocale('tr')
    expect(host.querySelector('[data-ag-codex-filter="all"]')?.textContent).toBe('Tümü')
    click(host.querySelector('[data-ag-stage-codex-toggle]'))
    expect(stage.el.getAttribute('data-ag-stage-mode')).toBe('stage')
    expect(host.querySelector('[data-ag-stage-frame]')?.hasAttribute('hidden')).toBe(false)
    expect(stage.canvas.width).toBeGreaterThan(0)
    expect(host.querySelector('[data-ag-mascot-bond-lv="cat"]')?.textContent).toBe('Lv.1')
    stage.close()
    expect(host.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    expect(document.getElementById('ag-prism-mascot-codex-css')).toBeNull()
    expectNoOwnedTimers()
    expect(JSON.parse(localStorage.getItem(bond.STORAGE_KEY)!).pets.cat.xp).toBe(9)
    stage.open()
    expect(host.querySelector('[data-ag-stage-codex-load]')?.textContent).toContain('2/18')
    click(host.querySelector('[data-ag-stage-codex-load]')); await settle()
    expect(load).toHaveBeenCalledOnce()
    stage.dispose()
    expect(document.getElementById('ag-prism-mascot-codex-css')).toBeNull()
    expectNoOwnedTimers()
  })

  it('cancels pending activation on close or detach, and retries a failed chunk only after an explicit click', async () => {
    let resolve!: (ui: MascotCodexUi) => void
    const load = vi.fn(() => new Promise<MascotCodexUi>(done => { resolve = done }))
    const { stage, host } = castingStage(load)
    stage.open(); click(host.querySelector('[data-ag-stage-codex-load]'))
    stage.close(); resolve(ui()); await settle()
    expect(host.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    expect(stage.el.hidden).toBe(true)
    stage.open(); click(host.querySelector('[data-ag-stage-codex-load]')); await settle()
    expect(stage.el.getAttribute('data-ag-stage-mode')).toBe('codex')
    host.remove(); await settle()
    expect(stage.isOpen()).toBe(false)
    expect(document.getElementById('ag-prism-mascot-codex-css')).toBeNull()
    expectNoOwnedTimers()

    const retry = vi.fn().mockRejectedValueOnce(new Error('chunk unavailable')).mockImplementation(async deps => create(deps))
    const next = castingStage(retry)
    next.stage.open(); click(next.host.querySelector('[data-ag-stage-codex-load]')); await settle()
    expect(retry).toHaveBeenCalledOnce()
    expect(next.host.querySelector<HTMLButtonElement>('[data-ag-stage-codex-load]')?.disabled).toBe(false)
    expect(next.host.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    click(next.host.querySelector('[data-ag-stage-codex-load]')); await settle()
    expect(retry).toHaveBeenCalledTimes(2)
    expect(next.stage.el.getAttribute('data-ag-stage-mode')).toBe('codex')
    next.stage.dispose()
    expectNoOwnedTimers()
  })

  it('cancels the active stage animation while reading the codex and starts it again on return', async () => {
    const { stage, host } = castingStage(undefined, false)
    stage.open()
    expect(stage.getActiveRafId()).not.toBe(0)
    click(host.querySelector('[data-ag-stage-codex-load]')); await settle()
    expect(stage.getActiveRafId()).toBe(0)
    expectNoOwnedTimers()
    click(host.querySelector('[data-ag-stage-codex-toggle]'))
    expect(stage.getActiveRafId()).not.toBe(0)
    stage.close()
    expectNoOwnedTimers()
  })

  it('keeps the resident state across a separately bundled panel without exporting or reading takeover globals', async () => {
    const before = Object.getOwnPropertyNames(window).filter(key => key.startsWith('__ag'))
    // esbuild runs in Node's own realm; jsdom's Uint8Array has a different identity.
    const bundled = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { build } from 'esbuild';
      const result = await build({ entryPoints: ['src/theme/client/deferred/mascot-codex.ts'], bundle: true, write: false, format: 'cjs', platform: 'browser', target: ['chrome120'] });
      process.stdout.write(result.outputFiles[0].text);
    `], { encoding: 'utf8' })
    const module = { exports: {} as { create(deps: { bond: typeof bond; i18n: typeof i18n }): MascotCodexUi } }
    new Function('module', 'exports', bundled)(module, module.exports)
    const rig = liveRig()
    rig.poke('cat')
    const api = module.exports.create({ bond, i18n })
    cleanup.push(() => api.dispose(document))
    const host = document.createElement('div'); document.body.append(host)
    api.mountCodexPanel({ doc: document, win: window, container: host })
    expect(localStorage.getItem(bond.STORAGE_KEY)).toBeNull()
    expect(host.querySelector('[data-ag-codex-pet="cat"]')?.textContent).toContain('4/30')
    expect(Object.getOwnPropertyNames(window).filter(key => key.startsWith('__ag'))).toEqual(before)
    expect(bundled).not.toContain('__agPrismMascot')
  })
})
