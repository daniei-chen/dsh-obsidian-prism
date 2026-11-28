// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createPrismStore } from '../src/client/store.ts'
import { PrismGeneralRow } from '../src/client/ui/PrismGeneralRow.tsx'
import { PrismFooterAction } from '../src/client/ui/PrismFooterAction.tsx'
import { PrismOverlay } from '../src/client/ui/PrismOverlay.tsx'
import { PrismSettingsSection } from '../src/client/ui/PrismSettingsSection.tsx'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'
import { translatePrism } from '../src/shared/i18n.ts'

afterEach(() => {
  cleanup()
})

function stubRuntimeProps() {
  const handle = createPrismStore()
  const instance = handle.create()
  const useStore = (<T,>(selector: (s: ReturnType<typeof instance.store.getSnapshot>) => T) =>
    selector(instance.store.getSnapshot())) as never
  const stubHook = (() => undefined) as never
  return {
    instance,
    runtime: {
      useSessions: stubHook,
      useWorkspaces: stubHook,
      useStore,
      actions: instance.actions as never,
    },
  }
}

describe('ui-prism React slot components', () => {
  it('renders PrismGeneralRow, PrismFooterAction, and PrismOverlay and dispatches user actions', () => {
    const { instance, runtime } = stubRuntimeProps()
    instance.actions.syncEnvironment('en', 'dark')

    const setEnabled = vi.fn()
    const applyPreset = vi.fn()
    const { rerender } = render(
      <PrismGeneralRow {...runtime} setEnabled={setEnabled} applyPreset={applyPreset} />,
    )
    fireEvent.click(screen.getByText('Enabled'))
    expect(setEnabled).toHaveBeenCalledWith(false)
    fireEvent.click(screen.getByText('Deep Focus'))
    expect(applyPreset).toHaveBeenCalledWith('focus')

    const cyclePalette = vi.fn()
    const { rerender: rerenderFooter } = render(
      <PrismFooterAction {...runtime} wide={true} cyclePalette={cyclePalette} />,
    )
    fireEvent.click(screen.getByTitle('Cycle Prism Theme Preset'))
    expect(cyclePalette).toHaveBeenCalledWith('warm')

    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, palette: 'warm' }, 'memory', 1)
    rerenderFooter(<PrismFooterAction {...runtime} wide={true} cyclePalette={cyclePalette} />)
    expect(screen.getByText('Warm Charcoal / Alabaster')).toBeTruthy()

    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, palette: 'host' }, 'memory', 2)
    rerenderFooter(<PrismFooterAction {...runtime} wide={true} cyclePalette={cyclePalette} />)
    expect(screen.getByText('Follow Host')).toBeTruthy()
    fireEvent.click(screen.getByTitle('Cycle Prism Theme Preset'))
    expect(cyclePalette).toHaveBeenCalledWith('obsidian')

    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'memory', 3)
    rerenderFooter(<PrismFooterAction {...runtime} wide={false} cyclePalette={cyclePalette} />)
    expect(screen.queryByText('Disabled')).toBeNull()
    rerenderFooter(<PrismFooterAction {...runtime} wide={true} cyclePalette={cyclePalette} />)
    expect(screen.getAllByText('Disabled').length).toBeGreaterThanOrEqual(1)

    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: true }, 'memory', 4)
    const { container: overlayOn } = render(<PrismOverlay {...runtime} />)
    expect(overlayOn.querySelector('[data-ag-prism-overlay]')).not.toBeNull()

    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'memory', 5)
    rerender(<PrismGeneralRow {...runtime} setEnabled={setEnabled} applyPreset={applyPreset} />)
    const { container: overlayOff } = render(<PrismOverlay {...runtime} />)
    expect(overlayOff.querySelector('[data-ag-prism-overlay]')).toBeNull()
  })

  it('renders PrismSettingsSection across Appearance, Workspace, and Config & About tabs', async () => {
    const { instance, runtime } = stubRuntimeProps()
    instance.actions.syncEnvironment('en', 'dark')

    const setField = vi.fn()
    const applyPreset = vi.fn()
    const exportConfig = vi.fn(() => '{"schema":"obsidian-prism-config-v1","settings":{"palette":"warm"}}')
    const importConfig = vi.fn(async (txt: string) =>
      txt.includes('warm') ? ({ ok: true as const, settings: { palette: 'warm' as const } }) : ({ ok: false as const, error: 'invalid-json' as const }),
    )
    const resetDefaults = vi.fn(async () => {})
    const loadLocalFonts = vi.fn(async () => ['Inter', 'JetBrains Mono'])

    const baseProps = {
      ...runtime,
      close: () => {},
      setField,
      applyPreset,
      exportConfig,
      importConfig,
      resetDefaults,
      loadLocalFonts,
    }

    const { rerender } = render(<PrismSettingsSection {...baseProps} />)

    // Disabled state + light-mode obsidian (hides dark hint) vs light-mode warm (shows hint)
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false, palette: 'obsidian' }, 'memory', 2)
    instance.actions.syncEnvironment('en', 'light')
    rerender(<PrismSettingsSection {...baseProps} />)
    expect(screen.getByText('Disabled')).toBeTruthy()
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: true, palette: 'obsidian' }, 'memory', 3)
    rerender(<PrismSettingsSection {...baseProps} />)
    instance.actions.syncEnvironment('en', 'dark')
    rerender(<PrismSettingsSection {...baseProps} />)

    // Appearance controls
    fireEvent.click(screen.getByText('Enabled'))
    expect(setField).toHaveBeenCalledWith('enabled', false)
    fireEvent.click(screen.getByText('Full Visuals'))
    expect(applyPreset).toHaveBeenCalledWith('ultra')
    fireEvent.click(screen.getByText('Warm Charcoal / Alabaster'))
    expect(setField).toHaveBeenCalledWith('palette', 'warm')
    fireEvent.click(screen.getByText('Warm Alabaster'))
    expect(setField).toHaveBeenCalledWith('lightPreset', 'alabaster')
    fireEvent.click(screen.getByText('Cobalt'))
    expect(setField).toHaveBeenCalledWith('accentTone', 'cobalt')
    fireEvent.click(screen.getByText('Soft'))
    expect(setField).toHaveBeenCalledWith('cornerStyle', 'soft')
    fireEvent.click(screen.getByText('35%'))
    expect(setField).toHaveBeenCalledWith('ambientIntensity', '35')
    fireEvent.click(screen.getByText('Abyssal Glow'))
    expect(setField).toHaveBeenCalledWith('darkAuraStyle', 'neon')
    fireEvent.click(screen.getByText('Vivid'))
    expect(setField).toHaveBeenCalledWith('darkAura', 'vivid')
    fireEvent.click(screen.getByText('Quality'))
    expect(setField).toHaveBeenCalledWith('performanceMode', 'quality')
    fireEvent.click(screen.getByText('Standard'))
    expect(setField).toHaveBeenCalledWith('motionLevel', 'standard')
    fireEvent.click(screen.getAllByText('On')[0]!)
    expect(setField).toHaveBeenCalledWith('ignoreReducedMotion', true)
    fireEvent.click(screen.getByText('Ink'))
    expect(setField).toHaveBeenCalledWith('logoInk', 'foreground')
    fireEvent.click(screen.getByText('Classic'))
    expect(setField).toHaveBeenCalledWith('homeLayout', 'classic')
    fireEvent.click(screen.getAllByText('On')[1]!)
    expect(setField).toHaveBeenCalledWith('homeRipple', true)
    fireEvent.click(screen.getByText('Full'))
    expect(setField).toHaveBeenCalledWith('convRipple', 'full')
    fireEvent.click(document.querySelector('[data-prism-target-fps-opt="120"]')!)
    expect(setField).toHaveBeenCalledWith('targetFps', '120')
    fireEvent.change(screen.getByLabelText('Prism UI Language'), { target: { value: 'ja' } })
    expect(setField).toHaveBeenCalledWith('language', 'ja')
    fireEvent.click(screen.getByText('On (zh-CN)'))
    expect(setField).toHaveBeenCalledWith('hostLocalization', 'on')

    // Switch to Workspace tab with custom font active
    instance.actions.syncSettings(
      { ...DEFAULT_PRISM_SETTINGS, chatFont: 'custom', codeFont: 'custom' },
      'host',
      2,
    )
    rerender(<PrismSettingsSection {...baseProps} />)
    fireEvent.click(screen.getByText('Workspace'))

    fireEvent.change(screen.getByLabelText('Chat Body Font'), { target: { value: 'inter' } })
    expect(setField).toHaveBeenCalledWith('chatFont', 'inter')

    const chatCustomInput = screen.getByLabelText('Chat Body Font Custom Stack')
    fireEvent.change(chatCustomInput, { target: { value: 'Inter, bad;url(evil)' } })
    fireEvent.blur(chatCustomInput)
    expect(setField).toHaveBeenCalledWith('chatFontCustom', 'Inter')
    expect(screen.getByText('Unsafe or invalid font tokens were filtered out')).toBeTruthy()

    fireEvent.click(screen.getByText('Load Local Fonts'))
    await Promise.resolve()
    await Promise.resolve()
    const localFontSelect = screen.getByLabelText('Load Local Fonts', { selector: 'select' })
    fireEvent.change(localFontSelect, { target: { value: 'JetBrains Mono' } })
    expect(setField).toHaveBeenCalledWith('chatFontCustom', 'JetBrains Mono')
    fireEvent.change(localFontSelect, { target: { value: '' } })

    fireEvent.change(screen.getByLabelText('Code Monospace Font'), { target: { value: 'jetbrains' } })
    expect(setField).toHaveBeenCalledWith('codeFont', 'jetbrains')

    const codeCustomInput = screen.getByLabelText('Code Monospace Font Custom Stack')
    fireEvent.change(codeCustomInput, { target: { value: 'Cascadia Code' } })
    fireEvent.keyDown(codeCustomInput, { key: 'Escape' })
    fireEvent.keyDown(codeCustomInput, { key: 'Enter' })
    expect(setField).toHaveBeenCalledWith('codeFontCustom', 'Cascadia Code')
    fireEvent.blur(codeCustomInput)
    expect(setField).toHaveBeenCalledWith('codeFontCustom', 'Cascadia Code')

    fireEvent.keyDown(chatCustomInput, { key: 'Escape' })
    fireEvent.keyDown(chatCustomInput, { key: 'Enter' })

    const offBtns = screen.getAllByText('Off')
    fireEvent.click(offBtns[0]!)
    expect(setField).toHaveBeenCalledWith('codeLigatures', false)
    fireEvent.click(offBtns[1]!)
    expect(setField).toHaveBeenCalledWith('sidebarRestyle', false)
    fireEvent.click(offBtns[2]!)
    expect(setField).toHaveBeenCalledWith('sidebarCompact', false)
    fireEvent.click(offBtns[3]!)
    expect(setField).toHaveBeenCalledWith('sidebarNavFold', 'off')
    fireEvent.click(offBtns[4]!)
    expect(setField).toHaveBeenCalledWith('composerRestyle', false)
    fireEvent.click(screen.getByText('Host'))
    expect(setField).toHaveBeenCalledWith('placeholderStyle', 'host')
    fireEvent.click(offBtns[5]!)
    expect(setField).toHaveBeenCalledWith('smoothCaret', false)
    fireEvent.click(screen.getByText('Instant'))
    expect(setField).toHaveBeenCalledWith('scrollBottomMotion', 'instant')
    fireEvent.click(screen.getByText('Deepy Whale'))
    expect(setField).toHaveBeenCalledWith('mascot', 'whale')
    fireEvent.click(screen.getByText('Spout'))
    expect(document.querySelector('[data-prism-whale-casting-stage]')).not.toBeNull()

    // Casting stage pauses when motionLevel === 'off' or osReducedMotion && !ignoreReducedMotion
    instance.actions.syncSettings(
      { ...DEFAULT_PRISM_SETTINGS, enabled: true, mascot: 'whale', motionLevel: 'off' },
      'host',
      3,
    )
    rerender(<PrismSettingsSection {...baseProps} />)
    instance.actions.syncSettings(
      { ...DEFAULT_PRISM_SETTINGS, enabled: true, mascot: 'whale', motionLevel: 'subtle', ignoreReducedMotion: false },
      'host',
      4,
    )
    instance.actions.syncEnvironment('en', 'dark', true)
    rerender(<PrismSettingsSection {...baseProps} />)
    instance.actions.syncEnvironment('en', 'dark', false)
    rerender(<PrismSettingsSection {...baseProps} />)

    // Switch to Modules tab and verify M3B controls
    fireEvent.click(document.querySelector('[data-prism-tab="modules"]')!)
    fireEvent.click(document.querySelector('[data-prism-telemetry-opt="off"]')!)
    expect(setField).toHaveBeenCalledWith('telemetryModule', 'off')
    fireEvent.click(document.querySelector('[data-prism-telemetry-quota-opt="both"]')!)
    expect(setField).toHaveBeenCalledWith('telemetryQuotaMode', 'both')
    fireEvent.click(document.querySelector('[data-prism-effort-slider-opt="on"]')!)
    expect(setField).toHaveBeenCalledWith('effortSliderModule', 'on')
    fireEvent.click(document.querySelector('[data-prism-effort-memory-opt="off"]')!)
    expect(setField).toHaveBeenCalledWith('effortMemory', 'off')
    fireEvent.click(document.querySelector('[data-prism-periodic-picker-opt="on"]')!)
    expect(setField).toHaveBeenCalledWith('periodicModelPicker', 'on')

    // Switch to Config & About tab and verify Section 7 attribution + export/import/reset
    fireEvent.click(screen.getByText('Config & About'))
    expect(screen.getByText(/Obsidian Prism by @RMvdesi/i)).toBeTruthy()
    expect(screen.getByText(/https:\/\/github\.com\/RMvdesi\/obsidian-prism/i)).toBeTruthy()
    expect(screen.getByText(/GPL-3\.0-only/i)).toBeTruthy()

    // Failing import branch
    const jsonArea = screen.getByLabelText('Import JSON')
    fireEvent.change(jsonArea, { target: { value: '{bad}' } })
    fireEvent.click(screen.getByText('Apply Import'))
    await waitFor(() => {
      expect(screen.getByText('Import failed: invalid JSON or unsafe payload')).toBeTruthy()
    })

    // Export then valid import
    fireEvent.click(screen.getByText('Export Sanitized JSON'))
    expect(exportConfig).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Apply Import'))
    await waitFor(() => {
      expect(importConfig).toHaveBeenCalledTimes(2)
      expect(screen.getByText('Configuration validated and imported')).toBeTruthy()
    })

    fireEvent.click(screen.getByText('Reset Defaults'))
    await waitFor(() => {
      expect(resetDefaults).toHaveBeenCalledTimes(1)
    })
  })

  it('keeps custom font inputs controlled across Load Local Fonts and Reset Defaults', async () => {
    const { instance, runtime } = stubRuntimeProps()
    instance.actions.syncEnvironment('en', 'dark')
    instance.actions.syncSettings(
      { ...DEFAULT_PRISM_SETTINGS, chatFont: 'custom', codeFont: 'custom' },
      'host',
      1,
    )

    const useLiveStore = (<T,>(selector: (s: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      useSyncExternalStore(
        listener => instance.store.subscribe(listener),
        () => selector(instance.store.getSnapshot()),
      )) as never

    let version = 2
    const setField = (key: keyof typeof DEFAULT_PRISM_SETTINGS, value: unknown): void => {
      const current = instance.store.getSnapshot().settings
      instance.actions.syncSettings({ ...current, [key]: value }, 'host', version++)
    }
    const resetDefaults = async (): Promise<void> => {
      instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS }, 'host', version++)
    }

    render(
      <PrismSettingsSection
        {...runtime}
        useStore={useLiveStore}
        close={() => {}}
        setField={setField as never}
        applyPreset={() => {}}
        exportConfig={() => '{}'}
        importConfig={async () => ({ ok: true, settings: {} })}
        resetDefaults={resetDefaults}
        loadLocalFonts={async () => ['IBM Plex Sans', 'JetBrains Mono']}
      />,
    )

    fireEvent.click(screen.getByText('Workspace'))
    const chatInput = screen.getByLabelText<HTMLInputElement>('Chat Body Font Custom Stack')
    fireEvent.change(chatInput, { target: { value: 'Georgia' } })
    fireEvent.blur(chatInput)
    expect(chatInput.value).toBe('Georgia')

    fireEvent.click(screen.getByText('Load Local Fonts'))
    const localSelect = await screen.findByLabelText('Load Local Fonts', { selector: 'select' })
    fireEvent.change(localSelect, { target: { value: 'IBM Plex Sans' } })
    expect(chatInput.value).toBe('IBM Plex Sans')

    const codeInput = screen.getByLabelText<HTMLInputElement>('Code Monospace Font Custom Stack')
    fireEvent.change(codeInput, { target: { value: 'Fira Code' } })
    fireEvent.keyDown(codeInput, { key: 'Enter' })
    expect(codeInput.value).toBe('Fira Code')

    fireEvent.click(screen.getByText('Config & About'))
    fireEvent.click(screen.getByText('Reset Defaults'))
    await waitFor(() => {
      expect(instance.store.getSnapshot().settings.chatFontCustom).toBe('')
      expect(instance.store.getSnapshot().settings.codeFontCustom).toBe('')
    })
    fireEvent.click(screen.getByText('Workspace'))
    fireEvent.change(screen.getByLabelText('Chat Body Font'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('Code Monospace Font'), { target: { value: 'custom' } })
    expect(screen.getByLabelText<HTMLInputElement>('Chat Body Font Custom Stack').value).toBe('')
    expect(screen.getByLabelText<HTMLInputElement>('Code Monospace Font Custom Stack').value).toBe('')

    // Exercise M3C Workspace contextMenu, Modules omniModule/linkTarget, Thought tab & Beta Lab tab
    const ctxMenuBtn = document.querySelector<HTMLButtonElement>('[data-prism-context-menu-opt="false"]')
    if (ctxMenuBtn) fireEvent.click(ctxMenuBtn)

    fireEvent.click(screen.getByText('Modules'))
    const omniOpt = document.querySelector<HTMLButtonElement>('[data-prism-omni-module-opt="off"]')
    if (omniOpt) fireEvent.click(omniOpt)
    const linkOpt = document.querySelector<HTMLButtonElement>('[data-prism-link-target-opt="external"]')
    if (linkOpt) fireEvent.click(linkOpt)

    const rpcLog: Array<{ url: string; action: string; params: Record<string, unknown> }> = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const urlStr = typeof url === 'string' ? url : ''
      const bodyStr = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(bodyStr) as { action?: string; params?: Record<string, unknown> }
      const action = parsed.action ?? ''
      const params = parsed.params ?? {}
      rpcLog.push({ url: urlStr, action, params })
      if (urlStr.includes('/thought/rpc') && action === 'get-config') {
        return new Response(JSON.stringify({
          ok: true,
          activeProfileId: 'prof-1',
          profiles: [
            {
              id: 'prof-1',
              name: 'DeepSeek',
              baseUrl: 'https://api.deepseek.com/v1',
              maskedApiKey: 'sk-t...1234',
              hasApiKey: true,
              model: 'deepseek-chat',
            },
            {
              id: 'prof-2',
              name: 'Local Ollama',
              baseUrl: 'http://127.0.0.1:11434/v1',
              maskedApiKey: '',
              hasApiKey: false,
              model: 'qwen2.5',
            },
          ],
          stylePreset: 'technical',
          customPrompt: 'Initial prompt',
          proxyMode: 'auto',
          proxyUrl: '',
          translateToolSummaries: true,
          translateTitles: false,
        }), { status: 200 })
      }
      if (urlStr.includes('/suggester/rpc') && action === 'get-config') {
        return new Response(JSON.stringify({
          ok: true,
          enabled: false,
          ttlMinutes: 15,
          activeProfileId: 'prof-1',
          modelsByProfile: { 'prof-1': 'deepseek-chat' },
          profiles: [
            { id: 'prof-1', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', maskedApiKey: 'sk-t...1234', hasApiKey: true, model: 'deepseek-chat' },
          ],
        }), { status: 200 })
      }
      if (urlStr.includes('/wallpaper/rpc') && action === 'get-config') {
        return new Response(JSON.stringify({
          ok: true,
          enabled: false,
          mediaPath: '',
          opacity: 0.28,
          blurPx: 4,
          dimOverlay: 0.45,
          fit: 'cover',
          pauseOnBlur: true,
        }), { status: 200 })
      }
      if (action === 'fetch-models') {
        return new Response(JSON.stringify({ ok: true, models: ['deepseek-chat', 'deepseek-reasoner'] }), { status: 200 })
      }
      if (action === 'test-connection') {
        return new Response(JSON.stringify({ ok: true, translatedText: 'Test OK', suggestion: 'Run tests' }), { status: 200 })
      }
      if (action === 'diagnose') {
        return new Response(JSON.stringify({ ok: true, summary: 'Healthy' }), { status: 200 })
      }
      if (action === 'pick-media') {
        return new Response(JSON.stringify({ ok: true, mediaPath: '/tmp/bg.png' }), { status: 200 })
      }
      if (urlStr.includes('/thought/rpc') && action === 'save-config') {
        if (typeof params.deleteProfileId === 'string') {
          return new Response(JSON.stringify({
            ok: true,
            activeProfileId: '',
            profiles: [],
          }), { status: 200 })
        }
        return new Response(JSON.stringify({
          ok: true,
          activeProfileId: 'prof-1',
          profiles: [{
            id: 'prof-1',
            name: 'DeepSeek',
            baseUrl: 'https://api.deepseek.com/v1',
            maskedApiKey: 'sk-t...1234',
            hasApiKey: true,
            model: 'deepseek-chat',
          }],
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })

    fireEvent.click(screen.getByText('Thought Translator'))
    await waitFor(() => {
      expect(screen.getByPlaceholderText<HTMLInputElement>('API Base URL').value).toBe('https://api.deepseek.com/v1')
    })
    fireEvent.click(screen.getByText('AI Model'))
    fireEvent.click(screen.getByText('Translate on Expand'))
    fireEvent.click(screen.getByText('Bilingual'))
    const tb = document.querySelector<HTMLElement>('[data-prism-thought-workbench]')
    expect(tb).not.toBeNull()

    // Switch profile, create + New, edit fields, Save with upsertProfile & valid enums
    fireEvent.change(screen.getByLabelText('Active AI Profile'), { target: { value: 'prof-2' } })
    fireEvent.click(document.querySelector('[data-prism-thought-new-profile]')!)
    fireEvent.change(screen.getByPlaceholderText('Profile Name'), { target: { value: 'CustomAI' } })
    fireEvent.change(screen.getByPlaceholderText('API Base URL'), { target: { value: 'https://api.deepseek.com/v1' } })
    fireEvent.change(screen.getByPlaceholderText('API Key'), { target: { value: 'sk-test' } })
    fireEvent.change(screen.getByPlaceholderText('Model Name'), { target: { value: 'deepseek-chat' } })
    fireEvent.change(screen.getByLabelText('Translation Style Preset'), { target: { value: 'concise' } })
    fireEvent.change(screen.getByLabelText('Outbound Proxy Mode'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByPlaceholderText('Proxy URL (http / socks)'), { target: { value: 'http://127.0.0.1:8080' } })
    fireEvent.change(screen.getByPlaceholderText('Custom Translation Prompt'), { target: { value: 'Be brief' } })
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Loaded 2 models')
    fireEvent.click(screen.getByText('Save Profile'))
    await screen.findByText('Saved')
    const saveCall = rpcLog.findLast(c => c.url.includes('/thought/rpc') && c.action === 'save-config')
    expect(saveCall?.params.stylePreset).toBe('concise')
    expect(saveCall?.params.proxyMode).toBe('custom')
    expect(saveCall?.params.upsertProfile).toMatchObject({ name: 'CustomAI', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test', model: 'deepseek-chat' })

    fireEvent.click(screen.getByText('Send Test'))
    await screen.findByText('Test OK')
    fireEvent.click(screen.getByText('1-Click Diagnose'))
    await screen.findByText('Healthy')
    fireEvent.click(screen.getByText('Clear Cache'))
    await screen.findByText('Cache cleared')
    fireEvent.click(document.querySelector('[data-prism-thought-delete-profile]')!)
    await screen.findByText('Deleted')

    fireEvent.click(screen.getByText('Beta Lab'))
    const studioOn = document.querySelector<HTMLButtonElement>('[data-prism-sidebar-studio-opt="on"]')
    if (studioOn) fireEvent.click(studioOn)
    const sugOn = document.querySelector<HTMLButtonElement>('[data-prism-suggester-opt="true"]')
    if (sugOn) fireEvent.click(sugOn)
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLSelectElement>('Suggester AI Profile').value).toBe('prof-1')
    })
    fireEvent.change(screen.getByLabelText('Suggester AI Profile'), { target: { value: 'prof-1' } })
    fireEvent.change(screen.getByLabelText('Suggester Model ID'), { target: { value: 'deepseek-reasoner' } })
    fireEvent.change(screen.getByLabelText('Cache TTL (Minutes)'), { target: { value: '30' } })
    const ttlSave = rpcLog.findLast(c => c.url.includes('/suggester/rpc') && c.action === 'save-config')
    expect(ttlSave?.params.ttlMinutes).toBe(30)
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Loaded 2 suggester models')
    fireEvent.change(screen.getByLabelText('Suggester Model ID list'), { target: { value: 'deepseek-chat' } })
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Run tests')
    fireEvent.click(screen.getByText('Clear Suggester Cache'))
    await screen.findByText('Suggester cache cleared')

    const wpOn = document.querySelector<HTMLButtonElement>('[data-prism-wallpaper-opt="true"]')
    if (wpOn) fireEvent.click(wpOn)
    fireEvent.change(screen.getByPlaceholderText('Local Image or Video Path'), { target: { value: '/media/bg.png' } })
    fireEvent.click(document.querySelector('[data-prism-wallpaper-apply]')!)
    await screen.findByText('Wallpaper applied')
    fireEvent.click(document.querySelector('[data-prism-wallpaper-pause-opt="false"]')!)
    fireEvent.click(screen.getByText('Choose Media'))
    await waitFor(() => { expect(fetchSpy).toHaveBeenCalled() })
    for (const rangeInput of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="range"]'))) {
      const val = rangeInput.max === '24' ? '12' : '0.4'
      fireEvent.change(rangeInput, { target: { value: val } })
    }
    fireEvent.change(screen.getByLabelText('Media Fit Mode'), { target: { value: 'contain' } })
    fireEvent.click(screen.getByText('Clear Wallpaper'))

    // Thought tab toggles (tool summaries, titles, model select, error catch paths)
    fireEvent.click(screen.getByText('Thought Translator'))
    fireEvent.click(document.querySelector('[data-prism-thought-tool-summaries-opt="true"]')!)
    fireEvent.click(document.querySelector('[data-prism-thought-titles-opt="true"]')!)
    fireEvent.click(document.querySelector('[data-prism-thought-tool-summaries-opt="false"]')!)
    fireEvent.click(document.querySelector('[data-prism-thought-titles-opt="false"]')!)
    const modelInput = screen.getByPlaceholderText('Model Name') as HTMLInputElement
    fireEvent.change(modelInput, { target: { value: '' } })
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Loaded 2 models')
    const modelSel = document.querySelector<HTMLSelectElement>('[data-prism-thought-workbench] select:not([aria-label])')
    if (modelSel) fireEvent.change(modelSel, { target: { value: 'deepseek-reasoner' } })

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('RPC err'))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('RPC err')
    fireEvent.click(screen.getByText('Save Profile'))
    await screen.findByText('RPC err')
    fireEvent.click(screen.getByText('Send Test'))
    await screen.findByText('RPC err')
    fireEvent.click(screen.getByText('1-Click Diagnose'))
    await screen.findByText('RPC err')
    fireEvent.click(screen.getByText('Clear Cache'))
    await screen.findByText('Cache cleared')

    fireEvent.click(screen.getByText('Beta Lab'))
    const wpOff = document.querySelector<HTMLButtonElement>('[data-prism-wallpaper-opt="false"]')
    if (wpOff) fireEvent.click(wpOff)
    for (const rangeInput of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="range"]'))) {
      fireEvent.change(rangeInput, { target: { value: rangeInput.max === '24' ? '4' : '0.3' } })
    }
    fireEvent.change(screen.getByLabelText('Media Fit Mode'), { target: { value: 'cover' } })

    fetchSpy.mockRestore()
    const rpcSpy = vi.spyOn(globalThis, 'fetch')
    rpcSpy.mockReset()
    rpcSpy.mockRejectedValueOnce(new Error('Pick cancelled by user'))
    fireEvent.click(screen.getByText('Choose Media'))
    await screen.findByText('Pick cancelled by user')
    rpcSpy.mockRejectedValueOnce('str pick err')
    fireEvent.click(screen.getByText('Choose Media'))
    await screen.findByText('Pick cancelled')
    rpcSpy.mockRejectedValueOnce(new Error('sug save err'))
    fireEvent.change(screen.getByLabelText('Cache TTL (Minutes)'), { target: { value: '0' } })
    const sugOff = document.querySelector<HTMLButtonElement>('[data-prism-suggester-opt="false"]')
    if (sugOff) fireEvent.click(sugOff)
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ mediaPath: '/media/off.png' }), { status: 200 }))
    fireEvent.click(screen.getByText('Choose Media'))
    await waitFor(() => {
      expect(screen.getByPlaceholderText<HTMLInputElement>('Local Image or Video Path').value).toBe('/media/off.png')
    })
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'WP denied' }), { status: 200 }))
    const wpOnLive = document.querySelector<HTMLButtonElement>('[data-prism-wallpaper-opt="true"]')
    if (wpOnLive) fireEvent.click(wpOnLive)
    await screen.findByText('WP denied')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'Bad path' }), { status: 200 }))
    fireEvent.click(document.querySelector('[data-prism-wallpaper-apply]')!)
    await screen.findByText('Bad path')
    rpcSpy.mockRejectedValueOnce(new Error('Apply err'))
    fireEvent.click(document.querySelector('[data-prism-wallpaper-apply]')!)
    await screen.findByText('Apply err')
    rpcSpy.mockRejectedValueOnce('str apply err')
    fireEvent.click(document.querySelector('[data-prism-wallpaper-apply]')!)
    await screen.findByText('Apply failed')
    rpcSpy.mockRejectedValueOnce(new Error('clear sug fail'))
    fireEvent.click(screen.getByText('Clear Suggester Cache'))
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'Sug fetch fail' }), { status: 200 }))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Sug fetch fail')
    rpcSpy.mockRejectedValueOnce('str sug fetch')
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Fetch failed')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'Sug test fail' }), { status: 200 }))
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Sug test fail')
    rpcSpy.mockRejectedValueOnce('str sug test')
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Test failed')

    fireEvent.click(screen.getByText('Thought Translator'))
    rpcSpy.mockRejectedValueOnce('fetch str')
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Fetch failed')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'Models err' }), { status: 200 }))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Models err')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Loaded 0 models')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'Test err' }), { status: 200 }))
    fireEvent.click(screen.getByText('Send Test'))
    await screen.findByText('Test err')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
    fireEvent.click(screen.getByText('Send Test'))
    await screen.findByText('OK')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    fireEvent.click(screen.getByText('1-Click Diagnose'))
    await screen.findByText('Healthy')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 200 }))
    fireEvent.click(screen.getByText('1-Click Diagnose'))
    await screen.findByText('Issue detected')

    fireEvent.click(screen.getByText('Beta Lab'))
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ path: '/media/p.png' }), { status: 200 }))
    fireEvent.click(screen.getByText('Choose Media'))
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
    fireEvent.click(screen.getByText('Choose Media'))
    await waitFor(() => {
      expect(screen.getByPlaceholderText<HTMLInputElement>('Local Image or Video Path').value).toBe('/media/p.png')
    })

    rpcSpy.mockRejectedValue('str err2')
    fireEvent.click(screen.getByText('Clear Wallpaper'))
    fireEvent.click(screen.getByText('Thought Translator'))
    fireEvent.click(screen.getByText('Save Profile'))
    await screen.findByText('Save failed')
    fireEvent.click(screen.getByText('Send Test'))
    await screen.findByText('Test failed')
    fireEvent.click(screen.getByText('1-Click Diagnose'))
    await screen.findByText('Diagnose failed')

    // Cover Save ok:false + Delete error
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'Invalid baseUrl' }), { status: 200 }))
    fireEvent.click(screen.getByText('Save Profile'))
    await screen.findByText('Invalid baseUrl')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({
      ok: true,
      activeProfileId: 'p-del',
      profiles: [{ id: 'p-del', name: 'ToDel', baseUrl: 'http://127.0.0.1:11434/v1', maskedApiKey: '', hasApiKey: false, model: 'm1' }],
    }), { status: 200 }))
    fireEvent.click(screen.getByText('Save Profile'))
    await screen.findByText('Saved')
    rpcSpy.mockRejectedValueOnce(new Error('Delete boom'))
    fireEvent.click(document.querySelector('[data-prism-thought-delete-profile]')!)
    await screen.findByText('Delete boom')
    rpcSpy.mockRejectedValueOnce('str del err')
    fireEvent.click(document.querySelector('[data-prism-thought-delete-profile]')!)
    await screen.findByText('Delete failed')

    // Cover unmount cancellation in useEffect, activeProfileId-only hydration, empty-profile branches,
    // wallpaper sliders when enabled + path fallback + Apply empty path + error without message
    cleanup()
    const cancelProps = {
      ...runtime,
      useStore: useLiveStore,
      close: () => {},
      setField: setField as never,
      applyPreset: () => {},
      exportConfig: () => '{}',
      importConfig: async () => ({ ok: true as const, settings: {} }),
      resetDefaults,
      loadLocalFonts: async () => [],
    }
    rpcSpy.mockReset()
    let holdHydrate!: (r: Response) => void
    rpcSpy.mockImplementationOnce(() => new Promise<Response>((r) => { holdHydrate = r }))
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const viewCancel = render(<PrismSettingsSection {...cancelProps} />)
    viewCancel.unmount()
    holdHydrate(new Response(JSON.stringify({ ok: true, activeProfileId: 'p1', profiles: [] }), { status: 200 }))
    await Promise.resolve()
    await Promise.resolve()

    rpcSpy.mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : ''
      const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { action?: string }
      if (u.includes('/thought/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({ ok: true, activeProfileId: 'x-only', translateToolSummaries: true }), { status: 200 })
      }
      if (u.includes('/suggester/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({ ok: true, enabled: false, profiles: [] }), { status: 200 })
      }
      if (u.includes('/wallpaper/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({ ok: true, enabled: true, path: '/media/from-path.png', pauseOnBlur: false }), { status: 200 })
      }
      if (u.includes('/suggester/rpc') && (b.action === 'fetch-models' || b.action === 'test-connection')) {
        return new Response(JSON.stringify({ ok: false }), { status: 200 })
      }
      if (u.includes('/wallpaper/rpc') && b.action === 'set-config') {
        return new Response(JSON.stringify({ ok: false }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })

    render(<PrismSettingsSection {...cancelProps} />)
    fireEvent.click(screen.getByText('Thought Translator'))
    await waitFor(() => {
      expect(rpcSpy).toHaveBeenCalled()
    })
    rpcSpy.mockRejectedValueOnce(new Error('ts err'))
    fireEvent.click(document.querySelector('[data-prism-thought-tool-summaries-opt="false"]')!)
    rpcSpy.mockRejectedValueOnce(new Error('tt err'))
    fireEvent.click(document.querySelector('[data-prism-thought-titles-opt="true"]')!)
    rpcSpy.mockRejectedValueOnce(new Error('prof err'))
    fireEvent.change(screen.getByLabelText('Active AI Profile'), { target: { value: '' } })
    fireEvent.change(screen.getByPlaceholderText('API Base URL'), { target: { value: '' } })
    fireEvent.click(screen.getByText('Save Profile'))
    await screen.findByText('Saved')
    // ok: false without error on Fetch / Save (with empty name & non-empty baseUrl) / Test
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 200 }))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Fetch failed')
    fireEvent.change(screen.getByPlaceholderText('Profile Name'), { target: { value: '' } })
    fireEvent.change(screen.getByPlaceholderText('API Base URL'), { target: { value: 'https://api.example.com/v1' } })
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 200 }))
    fireEvent.click(screen.getByText('Save Profile'))
    await screen.findByText('Save failed')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 200 }))
    fireEvent.click(screen.getByText('Send Test'))
    await screen.findByText('Test failed')

    fireEvent.click(screen.getByText('Beta Lab'))
    await waitFor(() => {
      expect(screen.getByPlaceholderText<HTMLInputElement>('Local Image or Video Path').value).toBe('/media/from-path.png')
    })
    fireEvent.click(document.querySelector('[data-prism-suggester-opt="true"]')!)
    fireEvent.change(screen.getByLabelText('Suggester Model ID'), { target: { value: 'm-ignored' } })
    // Empty-profile Fetch/Test ok:false without error, plus model dropdown when empty profile
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Fetch failed')
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Test failed')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, models: ['m1', 'm2'] }), { status: 200 }))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Loaded 2 suggester models')
    fireEvent.change(screen.getByLabelText('Suggester Model ID list'), { target: { value: 'm2' } })
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Suggester OK')

    // Sliders & Pause-on-Blur while wallpaperEnabled === true & set-config rejects / ok:false without error
    rpcSpy.mockRejectedValueOnce(new Error('pause err'))
    fireEvent.click(document.querySelector('[data-prism-wallpaper-pause-opt="true"]')!)
    for (const rangeInput of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="range"]'))) {
      fireEvent.change(rangeInput, { target: { value: rangeInput.max === '24' ? '12' : '0.5' } })
    }
    fireEvent.change(screen.getByLabelText('Media Fit Mode'), { target: { value: 'contain' } })
    fireEvent.click(document.querySelector('[data-prism-wallpaper-opt="true"]')!)
    await screen.findByText('Save failed')
    fireEvent.change(screen.getByPlaceholderText('Local Image or Video Path'), { target: { value: '' } })
    fireEvent.click(document.querySelector('[data-prism-wallpaper-apply]')!)
    await screen.findByText('Apply failed')

    // Cover fetch/test/save error instanceof Error on Suggester & Wallpaper Apply success with minimal response
    rpcSpy.mockRejectedValueOnce(new Error('Sug fetch err'))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Sug fetch err')
    rpcSpy.mockRejectedValueOnce(new Error('Sug test err'))
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Sug test err')
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    fireEvent.click(document.querySelector('[data-prism-wallpaper-apply]')!)
    await screen.findByText('Wallpaper applied')

    // Second hydrated pass: Thought neither boolean set, Suggester profiles populated with empty activeProfileId,
    // wallpaper disabled blur slider + save rejections
    cleanup()
    rpcSpy.mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : ''
      const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { action?: string }
      if (u.includes('/thought/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({ ok: true, activeProfileId: 'p0' }), { status: 200 })
      }
      if (u.includes('/suggester/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({
          ok: true,
          enabled: true,
          activeProfileId: '',
          profiles: [{ id: 'sp1', name: 'SP1', model: 'm-init' }],
          modelsByProfile: { sp1: 'm-init' },
        }), { status: 200 })
      }
      if (u.includes('/suggester/rpc') && b.action === 'fetch-models') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      if (u.includes('/suggester/rpc') && b.action === 'save-config') {
        return Promise.reject(new Error('save-cfg err'))
      }
      if (u.includes('/wallpaper/rpc') && b.action === 'set-config') {
        return Promise.reject(new Error('wp err'))
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    render(<PrismSettingsSection {...cancelProps} />)
    fireEvent.click(screen.getByText('Beta Lab'))
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Suggester Model ID').value).toBe('m-init')
    })
    fireEvent.click(document.querySelector('[data-prism-suggester-opt="false"]')!)
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Suggester OK')
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Loaded 0 suggester models')
    fireEvent.change(screen.getByLabelText('Suggester AI Profile'), { target: { value: 'sp1' } })
    fireEvent.click(document.querySelector('[data-prism-suggester-opt="true"]')!)
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Suggester OK')
    fireEvent.change(screen.getByLabelText('Suggester Model ID'), { target: { value: 'm-typed' } })
    rpcSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, models: ['m-init', 'm-alt'] }), { status: 200 }))
    fireEvent.click(screen.getByText('Fetch Models'))
    await screen.findByText('Loaded 2 suggester models')
    fireEvent.change(screen.getByLabelText('Suggester Model ID list'), { target: { value: 'm-alt' } })
    for (const rangeInput of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="range"]'))) {
      if (rangeInput.max === '24') fireEvent.change(rangeInput, { target: { value: '12' } })
    }
    await Promise.resolve()

    // Third pass: Thought translateTitles-only boolean + Suggester profile without model entry in modelsByProfile
    cleanup()
    rpcSpy.mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : ''
      const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { action?: string }
      if (u.includes('/thought/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({ ok: true, translateTitles: false }), { status: 200 })
      }
      if (u.includes('/suggester/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({
          ok: true,
          enabled: false,
          activeProfileId: 'sp-empty',
          profiles: [{ id: 'sp-empty', name: 'EmptyModel', model: '' }],
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    render(<PrismSettingsSection {...cancelProps} />)
    fireEvent.click(screen.getByText('Beta Lab'))
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLSelectElement>('Suggester AI Profile').value).toBe('sp-empty')
    })
    fireEvent.click(document.querySelector('[data-prism-suggester-opt="true"]')!)
    fireEvent.click(screen.getByText('Test Suggester'))
    await screen.findByText('Suggester OK')

    rpcSpy.mockRestore()
  })

  it('supports Feature #22 all-tab, live preview variants, light hints, font clears, casting poses, thought polish, config export/import, and about details', async () => {
    const upsertCalls: Array<Record<string, unknown>> = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : ''
      const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>
      if (u.includes('/thought/rpc')) {
        if (b.action === 'get-config') {
          return new Response(JSON.stringify({
            ok: true,
            activeProfileId: 'p-1',
            proxyMode: 'custom',
            proxyUrl: 'socks5://***@127.0.0.1:1080',
            profiles: [
              {
                id: 'p-1',
                name: 'Saved Proxy',
                baseUrl: 'https://api.deepseek.com/v1',
                model: 'deepseek-chat',
                hasApiKey: true,
                apiKeyMasked: 'sk-1***89',
              },
              {
                id: 'p-keyless',
                name: 'Local Ollama',
                baseUrl: 'http://127.0.0.1:11434/v1',
                model: 'qwen2.5',
                hasApiKey: false,
                apiKeyMasked: '',
              },
            ],
          }), { status: 200 })
        }
        if (b.action === 'save-config') {
          const p = (b.params ?? {}) as Record<string, unknown>
          upsertCalls.push(p)
          const up = (p.upsertProfile ?? {}) as { id?: string; apiKey?: string; clearApiKey?: boolean; name?: string }
          const hasKey = up.clearApiKey ? false : Boolean(up.apiKey || up.id === 'p-1')
          return new Response(JSON.stringify({
            ok: true,
            activeProfileId: 'p-1',
            proxyUrl: typeof p.proxyUrl === 'string' ? p.proxyUrl : '',
            profiles: [
              {
                id: up.id ?? 'p-1',
                name: up.name ?? 'Saved Proxy',
                baseUrl: 'https://api.deepseek.com/v1',
                model: 'deepseek-chat',
                hasApiKey: hasKey,
                apiKeyMasked: hasKey ? 'sk-1***89' : '',
              },
              {
                id: 'p-keyless',
                name: 'Local Ollama',
                baseUrl: 'http://127.0.0.1:11434/v1',
                model: 'qwen2.5',
                hasApiKey: false,
                apiKeyMasked: '',
              },
            ],
          }), { status: 200 })
        }
        if (b.action === 'diagnose') {
          return new Response(JSON.stringify({
            ok: true,
            machine: { ok: true, latencyMs: 12 },
            ai: { ok: false, error: 'Rate limit' },
          }), { status: 200 })
        }
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })

    const { instance, runtime } = stubRuntimeProps()
    instance.actions.syncEnvironment('en', 'dark')
    instance.actions.syncSettings({
      ...DEFAULT_PRISM_SETTINGS,
      lightPreset: 'warm' as never,
      accentTone: 'cobalt',
      cornerStyle: 'sharp',
      ambientIntensity: '0',
      darkAuraStyle: 'neon',
      codeLigatures: false,
      mascot: 'whale',
      chatFont: 'custom',
      chatFontCustom: 'Custom Serif',
      codeFont: 'custom',
      codeFontCustom: 'Custom Mono',
    }, 'memory', 1)

    const onLoadLocalFonts = vi.fn().mockResolvedValue(['JetBrains Mono', 'Inter'])
    const onImportConfig = vi.fn().mockResolvedValue({
      ok: true as const,
      settings: { palette: 'warm' as const },
      thought: {
        profiles: [{ name: 'Imported', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }],
      },
    })
    const onExportConfig = vi.fn(() => JSON.stringify({ version: 1, settings: DEFAULT_PRISM_SETTINGS }))
    const onReset = vi.fn(async () => {})
    const setField = vi.fn()
    const applyPreset = vi.fn()

    const urlCreateSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:prism-test')
    const urlRevokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    document.documentElement.classList.add('dark')
    const baseProps = {
      ...runtime,
      close: () => {},
      setField,
      applyPreset,
      exportConfig: onExportConfig,
      importConfig: onImportConfig,
      resetDefaults: onReset,
      loadLocalFonts: onLoadLocalFonts,
    }

    const { rerender } = render(<PrismSettingsSection {...baseProps} />)

    // Dark-mode lightPreset hint + live preview card
    expect(screen.getByText(translatePrism('en', 'lightPresetDarkHint'))).toBeTruthy()
    expect(document.querySelector('[data-prism-live-preview]')).toBeTruthy()

    // Switch to light mode & test warm + host lightPreset hints + live preview variants
    document.documentElement.classList.remove('dark')
    instance.actions.syncEnvironment('en', 'light')
    instance.actions.syncSettings({
      ...instance.store.getSnapshot().settings,
      palette: 'host',
      lightPreset: 'crystal',
      accentTone: 'iris',
      cornerStyle: 'soft',
      ambientIntensity: '100',
      darkAuraStyle: 'prism',
      codeLigatures: true,
    }, 'memory', 2)
    rerender(<PrismSettingsSection {...baseProps} />)
    expect(screen.getByText(translatePrism('en', 'lightPresetHintHost'))).toBeTruthy()

    instance.actions.syncSettings({
      ...instance.store.getSnapshot().settings,
      palette: 'warm',
      lightPreset: 'alabaster',
      accentTone: 'amber',
      cornerStyle: 'balanced',
    }, 'memory', 3)
    rerender(<PrismSettingsSection {...baseProps} />)
    expect(screen.getByText(translatePrism('en', 'lightPresetHintWarm'))).toBeTruthy()

    instance.actions.syncSettings({
      ...instance.store.getSnapshot().settings,
      palette: 'obsidian',
      accentTone: 'mono',
    }, 'memory', 4)
    rerender(<PrismSettingsSection {...baseProps} />)

    // Switch to "All Sections" tab -> mounts workspace (fonts + casting stage), thought, modules, beta, config simultaneously
    fireEvent.click(document.querySelector('[data-prism-tab="all"]')!)
    expect(document.querySelector('[data-prism-beta-notice]')).toBeTruthy()
    expect(document.querySelector('[data-prism-about-whale-notice]')).toBeTruthy()
    expect(document.querySelector('[data-prism-license-details]')).toBeTruthy()

    // Clear chat custom font + load local fonts for code font + clear code custom font
    fireEvent.click(document.querySelector('[data-prism-clear-chat-font]')!)
    expect(setField).toHaveBeenCalledWith('chatFontCustom', '')
    fireEvent.click(document.querySelector('[data-prism-code-load-fonts]')!)
    await waitFor(() => {
      expect(onLoadLocalFonts).toHaveBeenCalledTimes(1)
    })
    const codeFontSelect = screen.getByLabelText<HTMLSelectElement>('Code Monospace Font Load Local Fonts')
    fireEvent.change(codeFontSelect, { target: { value: '' } })
    fireEvent.change(codeFontSelect, { target: { value: 'JetBrains Mono' } })
    expect(setField).toHaveBeenCalledWith('codeFontCustom', 'JetBrains Mono')
    fireEvent.click(document.querySelector('[data-prism-clear-code-font]')!)
    expect(setField).toHaveBeenCalledWith('codeFontCustom', '')

    // Dimmed dependent rows (homeLayout='off', sidebarRestyle=false, composerRestyle=false) + dark warm follow accent preview
    document.documentElement.classList.add('dark')
    instance.actions.syncEnvironment('en', 'dark')
    instance.actions.syncSettings({
      ...instance.store.getSnapshot().settings,
      palette: 'warm',
      accentTone: 'follow',
      homeLayout: 'off',
      sidebarRestyle: false,
      composerRestyle: false,
    }, 'memory', 5)
    rerender(<PrismSettingsSection {...baseProps} />)
    expect(document.querySelectorAll('[data-ag-cs-dimmed="1"]').length).toBeGreaterThanOrEqual(4)

    // motionLevel='off' pauses whale casting stage; pose chip switches pose
    instance.actions.syncSettings({
      ...instance.store.getSnapshot().settings,
      motionLevel: 'off',
    }, 'memory', 5)
    rerender(<PrismSettingsSection {...baseProps} />)
    expect(document.querySelector('[data-prism-casting-paused]')).toBeTruthy()
    fireEvent.click(document.querySelector('[data-prism-casting-pose="happy"]')!)

    // Thought workbench: masked proxy preservation + clear key + clear proxy + diagnose grid + keyless badge
    await waitFor(() => {
      expect(document.querySelector('[data-prism-proxy-hint]')?.textContent).toBe(translatePrism('en', 'thoughtProxySavedAuthHint'))
    })
    fireEvent.click(screen.getByText(translatePrism('en', 'thoughtSaveBtn')))
    await waitFor(() => {
      expect(upsertCalls.some(c => !('proxyUrl' in c) && (c.upsertProfile as { name?: string } | undefined)?.name === 'Saved Proxy')).toBe(true)
    })

    // Invalid proxy URL hint then clear proxy
    const proxyInput = screen.getByPlaceholderText<HTMLInputElement>(translatePrism('en', 'thoughtProxyUrlTitle'))
    fireEvent.change(proxyInput, { target: { value: 'ftp://bad-proxy' } })
    expect(document.querySelector('[data-prism-proxy-hint]')?.textContent).toBe(translatePrism('en', 'thoughtProxyInvalidHint'))
    fireEvent.change(proxyInput, { target: { value: 'https://proxy.local:8443' } })
    expect(document.querySelector('[data-prism-proxy-hint]')?.textContent).toBe(translatePrism('en', 'thoughtProxyValidHint'))
    fireEvent.click(document.querySelector('[data-prism-thought-clear-proxy]')!)
    expect(proxyInput.value).toBe('')

    // Clear API Key
    fireEvent.click(document.querySelector('[data-prism-thought-clear-key]')!)
    await waitFor(() => {
      expect(upsertCalls.some(c => (c.upsertProfile as { clearApiKey?: boolean } | undefined)?.clearApiKey === true)).toBe(true)
    })

    // Switch to keyless profile to show keyless badge + run 1-Click Diagnose grid
    const profileSelect = screen.getByLabelText<HTMLSelectElement>(translatePrism('en', 'thoughtProfileSelectLabel'))
    fireEvent.change(profileSelect, { target: { value: 'p-keyless' } })
    expect(document.querySelector('[data-prism-thought-keyless]')).toBeTruthy()

    fireEvent.click(screen.getByText(translatePrism('en', 'thoughtDiagnoseBtn')))
    await waitFor(() => {
      expect(document.querySelector('[data-prism-thought-diagnose-grid]')).toBeTruthy()
    })

    // Config & About controls: autoUpdate, updateChannel, autoArchiveOnExit, Download JSON, File import, Reset
    fireEvent.click(document.querySelector('[data-prism-auto-update-opt="off"]')!)
    expect(setField).toHaveBeenCalledWith('autoUpdate', 'off')
    fireEvent.click(document.querySelector('[data-prism-update-channel-opt="beta"]')!)
    expect(setField).toHaveBeenCalledWith('updateChannel', 'beta')
    fireEvent.click(document.querySelector('[data-prism-auto-archive-opt="true"]')!)
    expect(setField).toHaveBeenCalledWith('autoArchiveOnExit', true)

    fireEvent.click(document.querySelector('[data-prism-download-json]')!)
    expect(onExportConfig).toHaveBeenCalled()
    expect(urlCreateSpy).toHaveBeenCalledTimes(1)
    expect(anchorClickSpy).toHaveBeenCalledTimes(1)
    expect(urlRevokeSpy).toHaveBeenCalledWith('blob:prism-test')
    // Second download reuses populated jsonBuffer
    fireEvent.click(document.querySelector('[data-prism-download-json]')!)
    expect(anchorClickSpy).toHaveBeenCalledTimes(2)

    const fileInput = document.querySelector('[data-prism-import-file]') as HTMLInputElement
    const mockFile = {
      text: async () =>
        JSON.stringify({
          settings: { palette: 'warm' },
          thought: {
            profiles: [{ name: 'Imported', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }],
          },
        }),
    }
    fireEvent.change(fileInput, { target: { files: [mockFile] } })
    await waitFor(() => {
      expect(onImportConfig).toHaveBeenCalled()
      expect(upsertCalls.some(c => (c.upsertProfile as { name?: string } | undefined)?.name === 'Imported')).toBe(true)
    })

    // Cover clear-key error & reject, skipped/unavailable diagnose, rejected import upsert, and blank activeProfileId export/download
    fetchSpy.mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : ''
      const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>
      if (u.includes('/thought/rpc')) {
        if (b.action === 'get-config') {
          return new Response(JSON.stringify({
            ok: true,
            activeProfileId: '',
            profiles: [{ id: '', name: 'BlankId', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasApiKey: true, apiKeyMasked: '***' }],
          }), { status: 200 })
        }
        if (b.action === 'diagnose') {
          return new Response(JSON.stringify({ ok: false, machine: { ok: false }, ai: { skipped: true } }), { status: 200 })
        }
        if (b.action === 'save-config') {
          return Promise.reject(new Error('save-err'))
        }
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    cleanup()
    render(<PrismSettingsSection {...baseProps} />)
    fireEvent.click(document.querySelector('[data-prism-tab="all"]')!)
    await waitFor(() => {
      expect(document.querySelector('[data-prism-thought-clear-key]')).toBeTruthy()
    })
    // Click Clear Key while thoughtActiveProfileId === '' -> skips RPC
    fireEvent.click(document.querySelector('[data-prism-thought-clear-key]')!)
    // Diagnose with machine unavailable & AI skipped
    fireEvent.click(screen.getByText(translatePrism('en', 'thoughtDiagnoseBtn')))
    await waitFor(() => {
      expect(screen.getByText('Skipped')).toBeTruthy()
      expect(screen.getByText('Unavailable')).toBeTruthy()
    })
    // Download JSON with thoughtActiveProfileId === '' & empty jsonBuffer
    fireEvent.click(document.querySelector('[data-prism-download-json]')!)
    // Import file when save-config rejects
    fireEvent.change(document.querySelector('[data-prism-import-file]')!, { target: { files: [mockFile] } })
    // Also test save-config returning ok: false on Clear Key + Export with empty profiles
    fetchSpy.mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : ''
      const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>
      if (u.includes('/thought/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({
          ok: true,
          activeProfileId: 'p-err',
          profiles: [{ id: 'p-err', name: 'Err', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasApiKey: true }],
        }), { status: 200 })
      }
      if (u.includes('/thought/rpc') && b.action === 'diagnose') {
        return new Response(JSON.stringify({ ok: true, machine: { ok: true }, ai: { ok: true } }), { status: 200 })
      }
      if (u.includes('/thought/rpc') && b.action === 'save-config') {
        return new Response(JSON.stringify({ ok: false }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    cleanup()
    render(<PrismSettingsSection {...baseProps} />)
    fireEvent.click(document.querySelector('[data-prism-tab="all"]')!)
    // Click Export & Download JSON BEFORE get-config resolves (thoughtProfiles === [], jsonBuffer === '')
    fireEvent.click(document.querySelector('[data-prism-export]')!)
    fireEvent.click(document.querySelector('[data-prism-download-json]')!)
    await waitFor(() => {
      expect(document.querySelector('[data-prism-thought-clear-key]')).toBeTruthy()
    })
    fireEvent.click(document.querySelector('[data-prism-thought-clear-key]')!)
    fireEvent.click(document.querySelector('[data-prism-export]')!)
    expect(onExportConfig).toHaveBeenCalledWith(expect.objectContaining({ activeProfile: 'p-err' }))
    fireEvent.click(screen.getByText(translatePrism('en', 'thoughtDiagnoseBtn')))
    await waitFor(() => {
      expect(screen.getAllByText('OK').length).toBeGreaterThanOrEqual(2)
    })
    // Also cover rejected save-config on Clear Key & awaited file import RPC rejection
    cleanup()
    fetchSpy.mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : ''
      const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>
      if (u.includes('/thought/rpc') && b.action === 'get-config') {
        return new Response(JSON.stringify({
          ok: true,
          activeProfileId: 'p-rej',
          profiles: [{ id: 'p-rej', name: 'Rej', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasApiKey: true }],
        }), { status: 200 })
      }
      if (u.includes('/thought/rpc') && b.action === 'save-config') {
        return Promise.reject(new Error('net err'))
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    render(<PrismSettingsSection {...baseProps} />)
    fireEvent.click(document.querySelector('[data-prism-tab="all"]')!)
    // Click Download JSON right after mount while jsonBuffer is '' and thoughtProfiles is []
    fireEvent.click(document.querySelector('[data-prism-download-json]')!)
    await waitFor(() => {
      expect(document.querySelector('[data-prism-thought-clear-key]')).toBeTruthy()
    })
    fireEvent.click(document.querySelector('[data-prism-thought-clear-key]')!)
    fireEvent.change(document.querySelector('[data-prism-import-file]')!, { target: { files: [mockFile] } })
    await waitFor(() => {
      expect(screen.getByText(translatePrism('en', 'importSuccess'))).toBeTruthy()
    })
    await new Promise(r => setTimeout(r, 15))

    fireEvent.click(screen.getByText(translatePrism('en', 'resetConfigBtn')))
    await waitFor(() => {
      expect(onReset).toHaveBeenCalledTimes(1)
      expect(screen.getByText(translatePrism('en', 'resetSuccess'))).toBeTruthy()
    })

    urlCreateSpy.mockRestore()
    urlRevokeSpy.mockRestore()
    anchorClickSpy.mockRestore()
    fetchSpy.mockRestore()
  })

  it('renders PrismGeneralRow active preset and quickCustomize studio jump', () => {
    const { instance, runtime } = stubRuntimeProps()
    instance.actions.syncEnvironment('en', 'dark')
    const applyPreset = vi.fn()
    const setEnabled = vi.fn()
    const navBtn = document.createElement('button')
    navBtn.setAttribute('data-settings-nav-item', 'prism')
    const navClickSpy = vi.fn()
    navBtn.addEventListener('click', navClickSpy)
    document.body.appendChild(navBtn)

    render(
      <PrismGeneralRow
        {...runtime}
        applyPreset={applyPreset}
        setEnabled={setEnabled}
      />,
    )

    const ultraBtn = document.querySelector('[data-prism-preset="ultra"]')!
    expect(ultraBtn.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(document.querySelector('[data-prism-open-studio]')!)
    expect(navClickSpy).toHaveBeenCalledTimes(1)
    navBtn.remove()
  })

  it('renders PrismFooterAction in expanded and rail modes with quick-switcher popover and Studio jump', async () => {
    const { instance, runtime } = stubRuntimeProps()
    instance.actions.syncEnvironment('en', 'dark')
    const cyclePalette = vi.fn()
    const applyPreset = vi.fn()
    const setField = vi.fn()

    const settingsTrigger = document.createElement('button')
    settingsTrigger.setAttribute('data-settings-trigger', '')
    const spawnNav = vi.fn(() => {
      const navBtn = document.createElement('button')
      navBtn.setAttribute('data-settings-nav-item', 'prism')
      navBtn.addEventListener('click', () => {
        navBtn.dataset.clicked = '1'
      })
      document.body.appendChild(navBtn)
    })
    settingsTrigger.addEventListener('click', spawnNav)
    document.body.appendChild(settingsTrigger)

    const { rerender, unmount } = render(
      <PrismFooterAction
        {...runtime}
        wide={false}
        cyclePalette={cyclePalette}
        applyPreset={applyPreset}
        setField={setField}
      />,
    )

    // Rail mode has circular toggle + popover trigger; toggle twice + innerWidth=0 fallback + disabled + non-Escape key
    const origW = window.innerWidth
    const origH = window.innerHeight
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 0 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 0 })
    const popTrigger = document.querySelector('[data-prism-footer-popover-trigger]')!
    expect(popTrigger).toBeTruthy()
    fireEvent.click(popTrigger)
    const popover = document.querySelector('[data-prism-footer-popover]')!
    expect(popover).toBeTruthy()
    // Non-Escape key keeps open; clicking trigger again closes
    fireEvent.keyDown(document, { key: 'Enter' })
    expect(document.querySelector('[data-prism-footer-popover]')).toBeTruthy()
    fireEvent.click(popTrigger)
    expect(document.querySelector('[data-prism-footer-popover]')).toBeNull()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH })

    fireEvent.click(popTrigger)

    // Click inside popover keeps it open, change controls call handlers
    fireEvent.pointerDown(document.querySelector('[data-prism-footer-popover]')!)
    expect(document.querySelector('[data-prism-footer-popover]')).toBeTruthy()

    fireEvent.click(document.querySelector('[data-prism-footer-enabled]')!)
    expect(setField).toHaveBeenCalledWith('enabled', false)
    fireEvent.click(document.querySelector('[data-prism-footer-preset="focus"]')!)
    expect(applyPreset).toHaveBeenCalledWith('focus')
    fireEvent.click(document.querySelector('[data-prism-footer-light-preset="alabaster"]')!)
    expect(setField).toHaveBeenCalledWith('lightPreset', 'alabaster')
    fireEvent.click(document.querySelector('[data-prism-footer-palette="warm"]')!)
    expect(setField).toHaveBeenCalledWith('palette', 'warm')
    fireEvent.click(document.querySelector('[data-prism-footer-accent="cobalt"]')!)
    expect(setField).toHaveBeenCalledWith('accentTone', 'cobalt')
    fireEvent.click(document.querySelector('[data-prism-footer-mascot]')!)
    expect(setField).toHaveBeenCalledWith('mascot', 'whale')

    // Studio jump opens settings trigger and clicks nav item on next macrotask
    fireEvent.click(document.querySelector('[data-prism-footer-open-studio]')!)
    expect(spawnNav).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      const nav = document.querySelector('[data-settings-nav-item="prism"]') as HTMLElement | null
      expect(nav?.dataset.clicked).toBe('1')
    })

    // Re-open in expanded mode without setField, enabled: false (quickDisable in popover), then rapid studio jumps + unmount
    instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, enabled: false, mascot: 'whale' }, 'memory', 1)
    rerender(
      <PrismFooterAction
        {...runtime}
        wide
        cyclePalette={cyclePalette}
        applyPreset={applyPreset}
      />,
    )
    fireEvent.click(document.querySelector('[data-prism-footer-popover-trigger]')!)
    expect(document.querySelector('[data-prism-footer-popover]')).toBeTruthy()
    expect(document.querySelector('[data-prism-footer-enabled]')?.textContent).toBe('Disabled')
    fireEvent.click(document.querySelector('[data-prism-footer-palette="obsidian"]')!)
    expect(cyclePalette).toHaveBeenCalledWith('obsidian')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('[data-prism-footer-popover]')).toBeNull()

    // Outside pointerdown closes popover
    fireEvent.click(document.querySelector('[data-prism-footer-popover-trigger]')!)
    expect(document.querySelector('[data-prism-footer-popover]')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(document.querySelector('[data-prism-footer-popover]')).toBeNull()

    // Direct studio jump when nav item already exists, then remove nav items & schedule rapid studio jumps + unmount
    fireEvent.click(document.querySelector('[data-prism-footer-popover-trigger]')!)
    fireEvent.click(document.querySelector('[data-prism-footer-open-studio]')!)
    expect(document.querySelector('[data-prism-footer-popover]')).toBeNull()

    document.querySelectorAll('[data-settings-nav-item="prism"]').forEach((el) => { el.remove() })
    // Detach spawnNav so second studio jump does not find [data-settings-nav-item="prism"] yet
    settingsTrigger.removeEventListener('click', spawnNav)
    fireEvent.click(document.querySelector('[data-prism-footer-popover-trigger]')!)
    fireEvent.click(document.querySelector('[data-prism-footer-open-studio]')!)
    fireEvent.click(document.querySelector('[data-prism-footer-popover-trigger]')!)
    fireEvent.click(document.querySelector('[data-prism-footer-open-studio]')!)
    unmount()

    document.querySelectorAll('[data-settings-nav-item="prism"]').forEach((el) => { el.remove() })
    settingsTrigger.remove()
  })
})
