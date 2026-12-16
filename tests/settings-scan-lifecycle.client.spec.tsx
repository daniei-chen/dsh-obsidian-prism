// @vitest-environment jsdom
import { StrictMode, useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { DEFAULT_PRISM_SETTINGS, type PrismSettings } from '../src/theme/shared/schema.ts'
import { translatePrism } from '../src/theme/shared/i18n.ts'
import css from '../src/theme/client/ui/PrismSettings.module.css'

const disposers: Array<() => void> = []
const t = (key: Parameters<typeof translatePrism>[1]) => translatePrism('en', key)

function panel(initial: Partial<PrismSettings> = {}) {
  const lane = createPrismSettingsMutationLane()
  disposers.push(lane.dispose)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment('en', 'dark')
  let revision = 0
  instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, mascot: 'off', motionLevel: 'off', ...initial }, 'memory', revision)
  const update = (patch: Partial<PrismSettings>) => instance.actions.syncSettings({
    ...instance.store.getSnapshot().settings, ...patch,
  }, 'memory', ++revision)
  const props = {
    useStore: (<T,>(select: (state: ReturnType<typeof instance.store.getSnapshot>) => T) => select(useSyncExternalStore(
      callback => instance.store.subscribe(callback), () => instance.store.getSnapshot(),
    ))) as never,
    actions: instance.actions as never,
    useSessions: (() => undefined) as never,
    useWorkspaces: (() => undefined) as never,
    runSettingsOperation: lane.run, ...lane.revisions,
    close: vi.fn(),
    setField: vi.fn(<K extends keyof PrismSettings>(key: K, value: PrismSettings[K]) => { update({ [key]: value }) }),
    applyPreset: vi.fn(), exportConfig: () => '{}',
    importConfig: async () => ({ ok: true as const, settings: {} }),
    resetDefaults: async () => {}, loadLocalFonts: async () => ['Fixture Sans'],
  }
  return { props, instance, update }
}

async function openAll() {
  await act(async () => { fireEvent.click(screen.getByRole('tab', { name: t('tabAll') })) })
}

async function search(value: string) {
  await act(async () => { fireEvent.change(document.querySelector(`.${css.settingsSearchInput}`)!, { target: { value } }) })
}

function result(key: keyof PrismSettings) {
  const region = document.querySelector<HTMLElement>(`.${css.searchResults}`)!
  return within(region).getAllByRole('button').find(button => button.querySelector('code')?.textContent === key)!
}

function row(key: keyof PrismSettings) {
  return document.querySelector<HTMLElement>(`[data-prism-setting="${key}"]`)!
    .closest<HTMLElement>(`.${css.row},label,fieldset,.${css.headerTop}`)!
}

function watchScans() {
  const query = vi.spyOn(Element.prototype, 'querySelectorAll')
  return () => query.mock.calls.filter((args, index) => args[0] === '[data-prism-setting]'
    && query.mock.contexts[index]?.hasAttribute('data-prism-settings-section')).length
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, profiles: [] }))))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  for (const dispose of disposers.splice(0)) dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('mounted settings search scans and panel lifetime', () => {
  it('waits for composition, cycles by identity and jumps without writing a setting', async () => {
    const f = panel()
    const scans = watchScans()
    render(<PrismSettingsSection {...f.props} />)
    const input = screen.getByRole('searchbox', { name: t('settingsSearchTitle') })
    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: '/' })
    expect(document.activeElement).toBe(input)
    fireEvent.compositionStart(input)
    await search('fo')
    expect(scans()).toBe(0)
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true)
    await search('font')
    fireEvent.compositionEnd(input)
    expect(scans()).toBe(1)
    const choices = document.querySelectorAll(`.${css.searchResultSelect}`)
    expect(choices.length).toBeGreaterThan(1)
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input.getAttribute('aria-activedescendant')).toBe(choices[choices.length - 1]!.id)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.getAttribute('aria-activedescendant')).toBe(choices[0]!.id)
    expect(document.activeElement).toBe(input)
    await search('palette')
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
    expect(fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })).toBe(true)
    expect(document.activeElement).toBe(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(row('palette').contains(document.activeElement)).toBe(true)
    expect(f.props.setField).not.toHaveBeenCalled()
    expect(scans()).toBe(1)
  })

  it.each([
    ['sidebarCompact', 'sidebarRestyle', 'en'],
    ['sidebarNavFold', 'sidebarRestyle', 'en'],
    ['placeholderStyle', 'composerRestyle', 'zh-CN'],
  ] as const)('focuses the parent of disabled %s and returns to the child when enabled', async (child, parent, locale) => {
    const f = panel({ [parent]: false })
    f.instance.actions.syncEnvironment(locale, 'dark')
    const scans = watchScans()
    render(<PrismSettingsSection {...f.props} />)
    const input = screen.getByRole('searchbox', { name: translatePrism(locale, 'settingsSearchTitle') })
    input.focus()
    await search(child)
    expect(row(child).dataset.prismSearchHidden).toBe('false')
    expect(row(parent).dataset.prismSearchHidden).toBe('false')
    const hint = translatePrism(locale, 'settingsSearchNeedParent').replace('{parent}', translatePrism(locale, `${parent}Title`))
    const off = within(row(parent)).getByRole('button', { pressed: true, description: hint })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(document.activeElement).toBe(off)
    expect(row(parent).dataset.prismSearchFocus).toBe('1')
    expect(row(child).querySelector('button:enabled')).toBeNull()
    expect(f.props.setField).not.toHaveBeenCalled()

    const on = within(row(parent)).getByRole('button', { pressed: false })
    on.focus()
    fireEvent.click(on)
    expect(screen.queryByText(hint)).toBeNull()
    expect(row(parent).dataset.prismSearchHidden).toBe('true')
    expect(document.activeElement).toBe(within(row(child)).getByRole('button', { pressed: true }))
    expect(row(child).dataset.prismSearchFocus).toBe('1')
    expect(f.props.setField).toHaveBeenCalledTimes(1)
    expect(f.props.setField).toHaveBeenCalledWith(parent, true)
    expect(scans()).toBe(1)
  })

  it('remembers which sidebar result to focus after the parent highlight expires', async () => {
    const f = panel({ sidebarRestyle: false })
    render(<PrismSettingsSection {...f.props} />)
    await search('sidebar')
    expect(result('sidebarCompact')).toBeTruthy()
    vi.useFakeTimers()
    fireEvent.click(result('sidebarNavFold'))
    act(() => { vi.advanceTimersByTime(1600) })
    expect(row('sidebarRestyle').hasAttribute('data-prism-search-focus')).toBe(false)
    expect(row('sidebarRestyle').contains(document.activeElement)).toBe(true)
    act(() => { f.update({ sidebarRestyle: true }) })
    expect(row('sidebarNavFold').contains(document.activeElement)).toBe(true)
    expect(f.props.setField).not.toHaveBeenCalled()
  })

  it('keeps focus in the search box if the user left the parent before an unlock', async () => {
    const f = panel({ sidebarRestyle: false })
    render(<PrismSettingsSection {...f.props} />)
    await search('sidebarNavFold')
    fireEvent.click(result('sidebarNavFold'))
    expect(row('sidebarRestyle').contains(document.activeElement)).toBe(true)
    const input = screen.getByRole('searchbox', { name: t('settingsSearchTitle') })
    input.focus()
    await act(async () => { f.update({ sidebarRestyle: true }) })
    expect(document.activeElement).toBe(input)
    fireEvent.click(result('sidebarNavFold'))
    expect(row('sidebarNavFold').contains(document.activeElement)).toBe(true)
    expect(f.props.setField).not.toHaveBeenCalled()
  })

  it('matches Turkish labels on an English system and keeps setting keys and English aliases case-insensitive', async () => {
    const lower = String.prototype.toLocaleLowerCase
    vi.spyOn(String.prototype, 'toLocaleLowerCase').mockImplementation(function (this: string, locales = 'en-US') {
      return lower.call(this, locales)
    })
    const f = panel()
    f.instance.actions.syncEnvironment('tr', 'dark')
    const scans = watchScans()
    render(<PrismSettingsSection {...f.props} nativeAppearance={{}} nativeTypography={{ setFamily: vi.fn(), setSize: vi.fn() }} />)
    await search('GİRİŞ')
    expect(result('composerRestyle').textContent).toContain(translatePrism('tr', 'composerRestyleTitle'))
    expect(result('placeholderStyle').textContent).toContain(translatePrism('tr', 'placeholderStyleTitle'))
    await search('SIDEBARCOMPACT')
    expect(result('sidebarCompact')).toBeTruthy()
    await search('INTERFACE')
    expect(document.querySelector('[data-prism-search-target="uiFont"]')?.textContent).toContain(translatePrism('tr', 'uiFontTitle'))
    await search('STAR PIXEL')
    expect(document.querySelector('[data-prism-search-target="tavern"]')?.textContent).toContain(translatePrism('tr', 'mascotTavernOpen'))
    expect(scans()).toBe(1)
  })

  it('keeps native editing keys and the modified filter when clearing a search; scopes tab shortcuts', async () => {
    const f = panel({ palette: 'warm' })
    render(<PrismSettingsSection {...f.props} />)
    await search('palette')
    fireEvent.click(screen.getByRole('button', { name: t('settingsModifiedOnly') }))
    const input = screen.getByRole('searchbox', { name: t('settingsSearchTitle') })
    fireEvent.click(document.querySelector('[data-prism-search-clear]')!)
    expect(document.activeElement).toBe(input)
    expect((input as HTMLInputElement).value).toBe('')
    expect(result('palette')).toBeTruthy()
    expect(screen.getByRole('button', { name: t('settingsModifiedOnly') }).getAttribute('aria-pressed')).toBe('true')
    expect(fireEvent.keyDown(input, { key: '2' })).toBe(true)
    expect(fireEvent.keyDown(input, { key: '/' })).toBe(true)
    const tab = screen.getByRole('tab', { selected: true })
    expect(fireEvent.keyDown(tab, { key: '2', ctrlKey: true })).toBe(true)
    fireEvent.keyDown(tab, { key: '2' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: t('tabWorkspace'), selected: true }))
    expect(document.querySelector(`.${css.searchResults}`)).toBeNull()
    expect(f.props.setField).not.toHaveBeenCalled()
  })

  it('does not scan inactive tabs or rescan/read labels for ordinary edits, queries, filters and focus', async () => {
    const scans = watchScans()
    const f = panel()
    render(<PrismSettingsSection {...f.props} />)
    await act(async () => { f.update({ palette: 'warm' }) })
    expect(scans()).toBe(0)
    await openAll()
    expect(scans()).toBe(1)
    const labelReads = vi.spyOn(Node.prototype, 'textContent', 'get')
    await act(async () => { f.update({ palette: 'obsidian', accentTone: 'amber' }) })
    await search('pal')
    await search('palette')
    fireEvent.click(screen.getByRole('button', { name: t('settingsModifiedOnly') }))
    fireEvent.click(screen.getByRole('button', { name: t('settingsModifiedOnly') }))
    fireEvent.click(result('palette'))
    expect(scans()).toBe(1)
    expect(labelReads.mock.contexts.filter(node => node instanceof Element && node.matches(`.${css.rowTitle},.${css.rowHint},legend`))).toHaveLength(0)
    expect(row('palette').contains(document.activeElement)).toBe(true)
  })

  it('updates modified-only results and grouped row visibility from current settings without a DOM rescan', async () => {
    const scans = watchScans()
    const f = panel({ palette: 'warm' })
    render(<PrismSettingsSection {...f.props} />)
    await search('palette')
    fireEvent.click(screen.getByRole('button', { name: t('settingsModifiedOnly') }))
    const paletteRow = row('palette')
    expect(result('palette')).toBeTruthy()
    expect(paletteRow.dataset.prismSearchHidden).toBe('false')
    fireEvent.click(document.querySelector('[data-prism-field-reset="palette"]')!)
    expect(f.props.setField).toHaveBeenCalledWith('palette', DEFAULT_PRISM_SETTINGS.palette)
    expect(screen.getByText(t('settingsNoResults'))).toBeTruthy()
    expect(paletteRow.dataset.prismSearchHidden).toBe('true')
    await act(async () => { f.update({ palette: 'warm' }) })
    expect(result('palette')).toBeTruthy()
    expect(paletteRow.dataset.prismSearchHidden).toBe('false')
    expect(scans()).toBe(1)
  })

  it('refreshes conditional font controls once per structural batch and keeps all controls in a matching row visible', async () => {
    const scans = watchScans()
    const f = panel()
    render(<PrismSettingsSection {...f.props} />)
    await search('chatFontCustom')
    expect(screen.getByText(t('settingsNoResults'))).toBeTruthy()
    await act(async () => { f.update({ chatFont: 'custom' }) })
    expect(result('chatFontCustom')).toBeTruthy()
    expect(scans()).toBe(2)
    expect(row('chatFontCustom')).toBe(row('chatFont'))
    expect(row('chatFont').dataset.prismSearchHidden).toBe('false')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('fontLoadLocal') })) })
    expect(document.querySelectorAll('[data-prism-setting="chatFontCustom"]')).toHaveLength(2)
    expect(scans()).toBe(3)
    await act(async () => { f.update({ chatFont: 'default' }) })
    expect(document.querySelector('[data-prism-setting="chatFontCustom"]')).toBeNull()
    expect(screen.getByText(t('settingsNoResults'))).toBeTruthy()
    expect(scans()).toBe(4)
  })

  it('refreshes translated labels once and scopes observation to its own section', async () => {
    const scans = watchScans()
    const f = panel()
    render(<PrismSettingsSection {...f.props} />)
    await openAll()
    const outside = document.createElement('div')
    document.body.append(outside)
    try {
      await act(async () => { outside.innerHTML = '<label data-prism-setting="chatFontCustom">Foreign native settings</label>' })
      expect(scans()).toBe(1)
      await act(async () => { f.instance.actions.syncEnvironment('zh-CN', 'dark') })
      expect(scans()).toBe(2)
      await search(translatePrism('zh-CN', 'paletteTitle'))
      expect(result('palette').textContent).toContain(translatePrism('zh-CN', 'paletteTitle'))
      expect(outside.querySelector('label')?.attributes).toHaveLength(1)
      expect(scans()).toBe(2)
    } finally { outside.remove() }
  })

  it('refreshes changed row labels but ignores unrelated panel messages and result DOM', async () => {
    const scans = watchScans()
    const f = panel()
    render(<PrismSettingsSection {...f.props} />)
    await openAll()
    const paletteRow = row('palette')
    await act(async () => { paletteRow.querySelector(`.${css.rowTitle}`)!.textContent = 'Fixture appearance label' })
    await search('Fixture appearance')
    expect(result('palette').textContent).toContain('Fixture appearance label')
    expect(scans()).toBe(2)
    await act(async () => {
      const note = document.createElement('p')
      note.textContent = 'Unrelated service progress'
      document.querySelector('[data-prism-settings-section]')!.append(note)
      note.remove()
    })
    expect(scans()).toBe(2)
  })

  it('indexes late rows and identity changes, then releases detached row metadata', async () => {
    const scans = watchScans()
    const f = panel()
    render(<PrismSettingsSection {...f.props} />)
    await search('chatFontCustom')
    const extraRow = document.createElement('label')
    extraRow.className = css.row
    const title = document.createElement('span')
    title.className = css.rowTitle
    title.textContent = 'Late settings control'
    const control = document.createElement('input')
    control.dataset.prismSetting = 'chatFontCustom'
    extraRow.append(title, control)
    await act(async () => { document.querySelector('[data-prism-settings-section]')!.append(extraRow) })
    expect(result('chatFontCustom')).toBeTruthy()
    expect(extraRow.dataset.prismSearchHidden).toBe('false')
    expect(scans()).toBe(2)
    await act(async () => { control.dataset.prismSetting = 'codeFontCustom' })
    expect(screen.getByText(t('settingsNoResults'))).toBeTruthy()
    expect(extraRow.dataset.prismSearchHidden).toBe('true')
    await search('codeFontCustom')
    fireEvent.click(result('codeFontCustom'))
    expect(extraRow.contains(document.activeElement)).toBe(true)
    await act(async () => { extraRow.remove() })
    expect(extraRow.hasAttribute('data-prism-search-hidden')).toBe(false)
    expect(extraRow.hasAttribute('data-prism-search-focus')).toBe(false)
    expect(screen.getByText(t('settingsNoResults'))).toBeTruthy()
    expect(scans()).toBe(4)
  })

  it('replaces the old highlight, keeps one timer, and expires the current highlight', async () => {
    const f = panel()
    render(<PrismSettingsSection {...f.props} />)
    await search('palette')
    vi.useFakeTimers()
    const timeout = vi.spyOn(globalThis, 'setTimeout')
    const cancel = vi.spyOn(globalThis, 'clearTimeout')
    fireEvent.click(result('palette'))
    const paletteRow = row('palette')
    const firstTimer = timeout.mock.results[timeout.mock.calls.findIndex(args => args[1] === 1600)]!.value
    await search('accentTone')
    fireEvent.click(result('accentTone'))
    expect(paletteRow.hasAttribute('data-prism-search-focus')).toBe(false)
    expect(row('accentTone').dataset.prismSearchFocus).toBe('1')
    expect(cancel).toHaveBeenCalledWith(firstTimer)
    expect(timeout.mock.calls.filter(args => args[1] === 1600)).toHaveLength(2)
    act(() => { vi.advanceTimersByTime(1600) })
    expect(row('accentTone').hasAttribute('data-prism-search-focus')).toBe(false)
  })

  it.each(['tab', 'locale', 'unmount'] as const)('cleans observer, row markers and highlight timer on %s changes', async change => {
    const observers: MutationObserver[] = []
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    const f = panel()
    const view = render(<PrismSettingsSection {...f.props} />)
    await search('palette')
    const root = document.querySelector('[data-prism-settings-section]')!
    observe.mock.calls.forEach((args, index) => { if (args[0] === root) observers.push(observe.mock.contexts[index]!) })
    expect(observers).toHaveLength(1)
    const paletteRow = row('palette')
    vi.useFakeTimers()
    const timeout = vi.spyOn(globalThis, 'setTimeout')
    const cancel = vi.spyOn(globalThis, 'clearTimeout')
    fireEvent.click(result('palette'))
    const timer = timeout.mock.results[timeout.mock.calls.findIndex(args => args[1] === 1600)]!.value
    if (change === 'tab') fireEvent.click(screen.getByRole('tab', { name: t('tabWorkspace') }))
    else if (change === 'locale') act(() => { f.instance.actions.syncEnvironment('zh-CN', 'dark') })
    else view.unmount()
    expect(disconnect.mock.contexts).toContain(observers[0])
    expect(paletteRow.hasAttribute('data-prism-search-focus')).toBe(false)
    expect(cancel).toHaveBeenCalledWith(timer)
    if (change !== 'locale') expect(paletteRow.hasAttribute('data-prism-search-hidden')).toBe(false)
  })

  it('retires observation outside All and mounts fresh controls when reopened under StrictMode', async () => {
    const scans = watchScans()
    const f = panel()
    const view = render(<StrictMode><PrismSettingsSection {...f.props} /></StrictMode>)
    await search('palette')
    const oldRow = row('palette')
    const baseline = scans()
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: t('tabConfig') })) })
    expect(oldRow.hasAttribute('data-prism-search-hidden')).toBe(false)
    await act(async () => { f.update({ chatFont: 'custom', palette: 'warm' }) })
    expect(scans()).toBe(baseline)
    await openAll()
    expect(scans()).toBe(baseline + 1)
    expect(row('palette')).not.toBe(oldRow)
    expect(result('palette')).toBeTruthy()
    expect(document.querySelector('[data-prism-setting="chatFontCustom"]')).toBeTruthy()
    view.unmount()
    await act(async () => { oldRow.append(document.createElement('input')) })
    expect(scans()).toBe(baseline + 1)
  })
})
