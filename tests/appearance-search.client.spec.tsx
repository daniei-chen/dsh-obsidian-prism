// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs'
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { APPEARANCE_KEYWORDS } from '../src/theme/client/ui/appearance-search.ts'
import { APPEARANCE_WALLPAPER_COPY } from '../src/theme/client/ui/appearance-wallpaper-copy.ts'
import { DEFAULT_PRISM_SETTINGS, SCENE_PRESETS } from '../src/theme/shared/schema.ts'
import { translatePrism } from '../src/theme/shared/i18n.ts'

const marker = 'data-ag-prism-wallpaper'
const releases: (() => void)[] = []
afterEach(() => {
  cleanup()
  for (const release of releases.splice(0)) release()
  document.documentElement.removeAttribute(marker)
})
function panel() {
  const lane = createPrismSettingsMutationLane()
  releases.push(lane.dispose)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment('en', 'dark')
  instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, ...SCENE_PRESETS.focus, chatFont: 'custom',
    chatFontCustom: 'Example Chat', codeFont: 'custom', codeFontCustom: 'Example Code' }, 'memory', 1)
  const mutate = vi.fn()
  const { container } = render(<PrismSettingsSection {...lane.revisions} runSettingsOperation={lane.run}
    useStore={((select: (s: ReturnType<typeof instance.store.getSnapshot>) => unknown) =>
      select(useSyncExternalStore(f => instance.store.subscribe(f), () => instance.store.getSnapshot()))) as never}
    actions={instance.actions as never} useSessions={(() => undefined) as never} useWorkspaces={(() => undefined) as never}
    close={vi.fn()} setField={mutate} applyPreset={mutate} exportConfig={() => '{}'} importConfig={vi.fn()} resetDefaults={vi.fn()}
    loadLocalFonts={vi.fn()} setHostTheme={mutate} hostThemePreference="dark" nativeHost applyAppearanceGroup={mutate}
    nativeTypography={{ setFamily: mutate, setSize: mutate }} nativeAppearance={{ fontFamilies: { text: 'My UI', terminal: 'My Mono' } }} />)
  const find = (selector: string) => container.querySelector<HTMLElement>(selector)!
  const search = (value: string) => fireEvent.change(find('input[id$="-settings-search"]'), { target: { value } })
  const result = (key: string) => [...container.querySelectorAll('[role="region"] button code')].find(code => code.textContent === key)?.parentElement
  return { container, find, result, search, mutate, instance }
}

const fixture = '.artifacts/upstream-prism-audit/vendor/prism-dock/dock-tab-appearance.js'
describe('appearance search across native and plugin settings', () => {
  it('compares the saved settings in the correct units and resets the host theme without touching the palette', async () => {
    const { find, instance, mutate, search } = panel()
    fireEvent.click(find('[data-prism-settings-modified-only]'))
    await act(async () => {})
    const values = (field: string) => [...find(`[data-prism-modified-values="${field}"]`).querySelectorAll('bdi')].map(v => v.textContent)
    expect(values('themeOverride')).toEqual([translatePrism('en', 'themeSystem'), translatePrism('en', 'themeDark')])
    expect(values('scenePreset')).toEqual([translatePrism('en', 'presetUltra'), translatePrism('en', 'presetFocus')])
    expect(values('ambientIntensity')).toEqual(['100%', '35%'])
    expect(values('targetFps')).toEqual(['180 FPS', '120 FPS'])
    expect(values('uiFont')).toEqual([translatePrism('en', 'chatFontDefault'), 'My UI'])
    expect(find('[data-prism-field-reset="uiFont"]')).toBeNull()
    expect(mutate).not.toHaveBeenCalled()
    fireEvent.click(find('[data-prism-field-reset="themeOverride"]'))
    expect(mutate.mock.calls).toEqual([['system']])
    act(() => instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, targetFps: 'native' }, 'memory', 2))
    expect(values('targetFps')).toEqual(['180 FPS', translatePrism('en', 'targetFpsNative')])
    act(() => instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, uiFontSize: '16px' }, 'memory', 3))
    expect(find('[data-prism-modified-values="targetFps"]')).toBeNull()
    expect(values('uiFontSize')[1]).toBe('16px')
    fireEvent.click(find('[data-prism-settings-modified-only]'))
    search('uiFontSize')
    expect(find('[data-prism-modified-values]')).toBeNull()
  })
  it.skipIf(!existsSync(fixture) && !process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE)('keeps all applicable beta.10 search aliases, excluding only desktop zoom and DLC packs', () => {
    const rows = readFileSync(fixture, 'utf8').match(/const SRCH='([^']+)'/)![1].split(';').map(row => row.split('|'))
    expect(rows).toHaveLength(36)
    expect(Object.fromEntries(rows.filter(([k]) => !['hostZoom', 'themeId'].includes(k)).map(([k,,, aliases]) => [k, aliases]))).toEqual(APPEARANCE_KEYWORDS)
  })
  it('focuses the real control of every applicable field across both schemes, including the four font inputs, without committing', async () => {
    const { find, result, search, mutate, instance } = panel()
    search('themeOverride')
    await act(async () => {})
    const filtered = (selector: string) => Boolean(find(selector).closest('[data-prism-search-hidden="true"]'))
    for (const row of ['[data-prism-custom-css-editor]', '[data-prism-native-font="text"]', '[data-prism-scene-preset]']) expect(filtered(row), row).toBe(true)
    search('nativeContentSize')
    fireEvent.click(result('nativeContentSize')!)
    expect(document.activeElement).toBe(find('[data-prism-native-font-size="text"]'))
    expect(filtered('[data-prism-panel-font-size]')).toBe(true)
    search('uiFontSize')
    fireEvent.click(result('uiFontSize')!)
    expect(document.activeElement).toBe(find('[data-prism-panel-font-size]'))
    expect(filtered('[data-prism-native-font-size="text"]')).toBe(true)
    search('customCss')
    expect(filtered('[data-prism-custom-css-editor]')).toBe(false)
    expect(filtered('[data-appearance-target="customAssets"]')).toBe(false)
    for (const key of Object.keys(APPEARANCE_KEYWORDS)) {
      if (key === 'lightPreset') continue
      search(key)
      const button = result(key)
      expect(button, key).toBeTruthy()
      fireEvent.click(button!)
      const focused = document.activeElement as HTMLElement
      expect(focused.dataset.appearanceTarget ?? focused.dataset.prismSetting, key).toBe(key)
      expect(focused.closest('[hidden],[data-prism-search-hidden="true"]'), key).toBeNull()
      if (key.endsWith('Custom')) expect(focused.tagName).toBe('INPUT')
      if (key === 'scenePreset') expect(focused.dataset.prismScenePreset).toBe('focus')
    }
    search('crystal alabaster')
    expect(result('lightPreset')).toBeFalsy()
    act(() => instance.actions.syncEnvironment('en', 'light'))
    fireEvent.click(result('lightPreset')!)
    expect(document.activeElement?.getAttribute('data-prism-setting')).toBe('lightPreset')
    search('warm host')
    expect(result('palette')).toBeFalsy()
    search('')
    fireEvent.click(find('[data-prism-settings-modified-only]'))
    for (const key of ['themeOverride','scenePreset','uiFontCustom','terminalFontCustom']) expect(result(key),key).toBeTruthy()
    expect(mutate).not.toHaveBeenCalled()
  })
  it('tracks actual mounted custom controls and keeps the local draft on tab changes', async () => {
    const { find, result, search, mutate } = panel()
    search('terminal xterm custom')
    await act(async () => {})
    const input = find('[data-prism-native-font-custom="terminal"]')
    fireEvent.change(input, { target: { value: 'A draft' } })
    fireEvent.click(find('[data-prism-tab="appearance"]'))
    fireEvent.click(find('[data-prism-tab="workspace"]'))
    expect(find('[data-prism-native-font-custom="terminal"]')).toHaveProperty('value', 'A draft')
    expect(mutate).not.toHaveBeenCalled()
    search('terminalFontCustom')
    expect(result('terminalFontCustom')).toBeTruthy()
    fireEvent.change(find('[data-prism-native-font="terminal"]'), { target: { value: 'default' } })
    await act(async () => {})
    expect(result('terminalFontCustom')).toBeFalsy()
  })
  it('explains home-only overrides separately from wallpaper and budget limits without locking or changing preferences', async () => {
    const { find, mutate, instance } = panel()
    const sync = (patch: Partial<typeof DEFAULT_PRISM_SETTINGS>) => act(() => instance.actions.syncSettings(
      { ...DEFAULT_PRISM_SETTINGS, motionLevel: 'standard', homeLayout: 'classic', ambientIntensity: '100',
        performanceMode: 'performance', targetFps: '120', ...patch }, 'memory', 2))
    const hint = (key: string) => find('[data-prism-motion-override="' + key + '"]')?.textContent
    sync({})
    expect(hint('ignoreReducedMotion')).toBeUndefined()
    expect(hint('targetFps')).toMatch(/60 FPS/)
    expect(hint('homeRipple')).toMatch(/resolution/)
    await act(async () => { document.documentElement.setAttribute(marker, 'on') })
    expect(hint('homeGlow')).toMatch(/Wallpaper.*home/)
    expect(hint('convRipple')).toMatch(/conversation ripples.*bottom aura/)
    sync({ homeLayout: 'off', targetFps: '60' })
    expect(hint('homeRipple')).toMatch(/layout is off/)
    expect(hint('targetFps')).toBeUndefined()
    expect(hint('convRipple')).toMatch(/bottom aura/)
    await act(async () => { document.documentElement.removeAttribute(marker) })
    sync({ homeLayout: 'off', performanceMode: 'balanced' })
    expect(hint('convRipple')).toBeUndefined()
    expect(hint('homeGlow')).toMatch(/layout is off/)
    sync({ motionLevel: 'off', homeLayout: 'off' })
    expect(hint('homeGlow')).toMatch(/layout is off/)
    expect(hint('convRipple')).toMatch(/Motion is off/)
    expect(hint('ignoreReducedMotion')).toMatch(/Motion is off/)
    expect(mutate).not.toHaveBeenCalled()
    fireEvent.click(find('[data-prism-home-glow-opt="false"]'))
    expect(mutate).toHaveBeenCalledExactlyOnceWith('homeGlow', false)
  })
  it('shows three translated hints only while the renderer is active and leaves theme controls usable', async () => {
    const { container, find, mutate, instance } = panel()
    const hints = () => [...container.querySelectorAll('[data-prism-wallpaper-override]')].map(node => node.textContent)
    expect(hints()).toEqual([])
    await act(async () => { document.documentElement.setAttribute(marker,'on') })
    for (const [locale, strings] of Object.entries(APPEARANCE_WALLPAPER_COPY)) {
      act(() => instance.actions.syncEnvironment(locale, 'dark'))
      expect(hints()).toEqual(Object.values(strings))
    }
    fireEvent.click(find('[data-prism-host-theme-opt="light"]'))
    expect(mutate).toHaveBeenCalledExactlyOnceWith('light')
    await act(async () => { document.documentElement.removeAttribute(marker) })
    expect(hints()).toEqual([])
  })
})
