// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { DEFAULT_PRISM_SETTINGS, MAX_CONFIG_IMPORT_BYTES } from '../src/theme/shared/schema.ts'
import { translatePrism } from '../src/theme/shared/i18n.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'

const mutationIdMatcher: unknown = expect.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i)

const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []

function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

afterEach(() => {
  cleanup()
  for (const lane of lanes.splice(0)) lane.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function settingsProps() {
  const lane = createPrismSettingsMutationLane()
  lanes.push(lane)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment('en', 'dark')
  return {
    runSettingsOperation: lane.run,
    ...lane.revisions,
    instance,
    useStore: (<T,>(select: (s: ReturnType<typeof instance.store.getSnapshot>) => T) =>
      select(instance.store.getSnapshot())) as never,
    useSessions: (() => undefined) as never,
    useWorkspaces: (() => undefined) as never,
    actions: instance.actions as never,
    close: vi.fn(),
    setField: vi.fn(),
    applyPreset: vi.fn(),
    exportConfig: vi.fn(() => '{}'),
    importConfig: vi.fn(async () => ({ ok: true as const, settings: {} })),
    resetDefaults: vi.fn(async () => {}),
    loadLocalFonts: vi.fn(async () => []),
  }
}

describe('Prism native settings keyboard and failure feedback', () => {
  it.each(['field', 'preset'] as const)('announces rejected %s saves above every tab and clears the alert after a successful edit', async (kind) => {
    const props = settingsProps()
    const pending = deferred()
    const callback = kind === 'field' ? props.setField : props.applyPreset
    callback.mockReturnValueOnce(pending.promise)
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(document.querySelector(kind === 'field' ? '[data-prism-palette-opt="warm"]' : '[data-prism-scene-preset="focus"]')!)
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => { pending.reject(new Error('host persistence failed')) })
    expect(screen.getByRole('alert').textContent).toBe(translatePrism('en', 'operationError'))
    fireEvent.click(screen.getByRole('tab', { name: translatePrism('en', 'tabWorkspace') }))
    expect(screen.getByRole('alert')).toBeTruthy()
    fireEvent.click(document.querySelector('[data-prism-scene-preset="eco"]')!)
    await waitFor(() => { expect(screen.queryByRole('alert')).toBeNull() })
  })

  it('contains synchronous persistence errors in the section alert', () => {
    const props = settingsProps()
    props.setField.mockImplementationOnce(() => { throw new Error('synchronous host failure') })
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(document.querySelector('[data-prism-palette-opt="warm"]')!)
    expect(screen.getByRole('alert').textContent).toBe(translatePrism('en', 'operationError'))
  })

  it('rejects stale save feedback from both older failures and older successes', async () => {
    const props = settingsProps()
    const oldFailure = deferred()
    const oldSuccess = deferred()
    const latestFailure = deferred()
    props.setField.mockReturnValueOnce(oldFailure.promise)
      .mockReturnValueOnce(oldSuccess.promise).mockReturnValueOnce(latestFailure.promise)
    render(<PrismSettingsSection {...props} />)
    const palette = document.querySelector('[data-prism-palette-opt="warm"]')!
    fireEvent.click(palette)
    fireEvent.click(palette)
    await act(async () => { oldFailure.reject(new Error('retired failure')) })
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(palette)
    await act(async () => { latestFailure.reject(new Error('current failure')) })
    expect(screen.getByRole('alert')).toBeTruthy()
    await act(async () => { oldSuccess.resolve() })
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('exposes selected and unselected segmented choices and updates them after a native setting change', () => {
    const props = settingsProps()
    props.instance.actions.syncSettings(DEFAULT_PRISM_SETTINGS, 'memory', 1)
    const { rerender } = render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: 'All' }))
    const choices = [...screen.getByRole('tabpanel').querySelectorAll<HTMLButtonElement>('button')]
      .filter(button => button.className.includes('segBtn'))
    expect(choices.length).toBeGreaterThan(90)
    for (const choice of choices) {
      expect(choice.getAttribute('aria-pressed')).toBe(choice.className.includes('segBtnActive') ? 'true' : 'false')
    }
    const on = document.querySelector<HTMLButtonElement>('[data-prism-omni-module-opt="on"]')!
    const off = document.querySelector<HTMLButtonElement>('[data-prism-omni-module-opt="off"]')!
    expect(on.getAttribute('aria-pressed')).toBe('true')
    expect(off.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(off)
    expect(props.setField).toHaveBeenCalledWith('omniModule', 'off')
    props.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, omniModule: 'off' }, 'memory', 2)
    rerender(<PrismSettingsSection {...props} />)
    expect(on.getAttribute('aria-pressed')).toBe('false')
    expect(off.getAttribute('aria-pressed')).toBe('true')
  })

  it('searches across settings, filters changed values, focuses a result and restores one field default', async () => {
    const props = settingsProps()
    props.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, palette: 'warm' }, 'memory', 2)
    const view = render(<PrismSettingsSection {...props} />)
    const search = screen.getByRole('searchbox', { name: translatePrism('en', 'settingsSearchTitle') })
    fireEvent.change(search, { target: { value: 'palette' } })
    expect(screen.getByRole('tab', { name: 'All' }).getAttribute('aria-selected')).toBe('true')
    const result = await waitFor(() => document.querySelector<HTMLButtonElement>('[class*="searchResultSelect"]'))
    expect(result.textContent).toContain('palette')
    fireEvent.click(result)
    const paletteRow = document.querySelector<HTMLElement>('[data-prism-setting="palette"]')?.closest('[class*="row"]')
    expect(paletteRow?.getAttribute('data-prism-search-focus')).toBe('1')
    expect(paletteRow?.contains(document.activeElement)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'settingsModifiedOnly') }))
    const reset = await screen.findByRole('button', { name: new RegExp(translatePrism('en', 'settingsResetField') + ':.*Palette') })
    fireEvent.click(reset)
    expect(props.setField).toHaveBeenCalledWith('palette', DEFAULT_PRISM_SETTINGS.palette)
    view.unmount()
  })

  it('indexes native controls outside segmented rows and focuses their owning control', async () => {
    const props = settingsProps()
    props.instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, language: 'tr', telemetrySpeedCard: true }, 'memory', 2)
    render(<PrismSettingsSection {...props} />)
    const search = screen.getByRole('searchbox', { name: translatePrism('en', 'settingsSearchTitle') })

    fireEvent.change(search, { target: { value: 'language' } })
    const languageResult = await waitFor(() => document.querySelector<HTMLButtonElement>('[class*="searchResultSelect"]'))
    expect(languageResult?.textContent).toContain('language')
    fireEvent.click(languageResult)
    expect(document.querySelector('[data-prism-setting="language"]')?.closest('[class*="row"]')?.getAttribute('data-prism-search-focus')).toBe('1')

    fireEvent.change(search, { target: { value: 'telemetrySpeedCard' } })
    const telemetryResult = await waitFor(() => document.querySelector<HTMLButtonElement>('[class*="searchResultSelect"]'))
    expect(telemetryResult?.textContent).toContain('telemetrySpeedCard')
    fireEvent.click(telemetryResult)
    expect(document.querySelector('[data-prism-setting="telemetrySpeedCard"]')?.closest('[class*="row"]')?.getAttribute('data-prism-search-focus')).toBe('1')

    fireEvent.change(search, { target: { value: 'chatFont' } })
    const chatFontResult = await waitFor(() => document.querySelector<HTMLButtonElement>('[class*="searchResultSelect"]'))
    expect(chatFontResult?.textContent).toContain('chatFont')
  })

  it('keeps retired layout and unsupported lifecycle switches out of settings', () => {
    render(<PrismSettingsSection {...settingsProps()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'All' }))
    expect(document.querySelector('[data-prism-sidebar-studio-opt]')).toBeNull()
    expect(document.querySelector('[data-prism-auto-update-opt], [data-prism-auto-archive-opt], [data-prism-update-channel-opt]')).toBeNull()
    expect(screen.getByText(translatePrism('en', 'configLifecycleHint'))).toBeTruthy()
    expect(document.querySelector('[data-prism-home-layout-opt="studio"]')).toBeTruthy()
  })

  it('has one tab stop and supports arrows, wrapping, Home and End with a named panel', () => {
    render(<PrismSettingsSection {...settingsProps()} />)
    const tabs = screen.getAllByRole('tab')
    const appearance = tabs[0]!
    const workspace = tabs[1]!
    const all = tabs.at(-1)!
    expect(tabs.filter(t => t.tabIndex === 0)).toEqual([appearance])
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(appearance.id)
    expect(appearance.getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id)

    appearance.focus()
    fireEvent.keyDown(appearance, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(workspace)
    expect(workspace.getAttribute('aria-selected')).toBe('true')
    expect(appearance.tabIndex).toBe(-1)
    expect(screen.getByLabelText('Chat Body Font')).toBeTruthy()
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(workspace.id)

    fireEvent.keyDown(workspace, { key: 'Home' })
    expect(document.activeElement).toBe(appearance)
    fireEvent.keyDown(appearance, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(all)
    fireEvent.keyDown(all, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(appearance)
    fireEvent.keyDown(appearance, { key: 'End' })
    expect(document.activeElement).toBe(all)
    expect(tabs.filter(t => t.tabIndex === 0)).toEqual([all])
    expect(fireEvent.keyDown(all, { key: 'ArrowDown' })).toBe(true)
  })

  it('announces persistence failures for imports and resets instead of success', async () => {
    const props = settingsProps()
    props.importConfig.mockRejectedValue(new Error('connection unavailable'))
    props.resetDefaults.mockRejectedValue(new Error('connection unavailable'))
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Config & About' }))
    fireEvent.click(screen.getByText('Apply Import'))
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(translatePrism('en', 'operationError')) })
    fireEvent.click(screen.getByText('Reset Defaults'))
    await waitFor(() => { expect(props.resetDefaults).toHaveBeenCalledOnce() })
    expect(screen.getByRole('status').textContent).toBe(translatePrism('en', 'operationError'))
    expect(screen.queryByText(translatePrism('en', 'resetSuccess'))).toBeNull()
  })

  it('reports download failure and releases a blob when initiating the download throws', () => {
    const createObjectURL = vi.fn(() => 'blob:prism-config')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL = createObjectURL
      static override revokeObjectURL = revokeObjectURL
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { throw new Error('download blocked') })
    render(<PrismSettingsSection {...settingsProps()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Config & About' }))
    fireEvent.click(screen.getByText('Download JSON'))
    expect(screen.getByRole('status').textContent).toBe(translatePrism('en', 'operationError'))
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:prism-config')
    expect(screen.queryByText(translatePrism('en', 'exportSuccess'))).toBeNull()
  })

  it('rejects oversized files before reading them and reports unreadable files', async () => {
    const props = settingsProps()
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Config & About' }))
    const input = screen.getByLabelText('Import File')
    const read = vi.fn(async () => '{}')
    fireEvent.change(input, { target: { files: [{ size: MAX_CONFIG_IMPORT_BYTES + 1, text: read }] } })
    expect(read).not.toHaveBeenCalled()
    expect(props.importConfig).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe(translatePrism('en', 'importError'))
    fireEvent.change(input, { target: { files: [{ size: 2, text: async () => { throw new Error('unreadable') } }] } })
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(translatePrism('en', 'operationError')) })
  })

  it.each([false, 'reject'] as const)('reports partial import when a translation profile cannot be saved (%s)', async (failure) => {
    const props = {
      ...settingsProps(),
      importConfig: vi.fn(async () => ({
        ok: true as const,
        settings: { palette: 'warm' as const },
        thought: { profiles: [{ name: 'Cloud', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' }] },
      })),
    }
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (failure === 'reject') throw new Error('connection unavailable')
      return new Response(JSON.stringify({ ok: false, error: 'API key required' }), { status: 200 })
    }))
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Config & About' }))
    fireEvent.click(screen.getByText('Apply Import'))
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(translatePrism('en', 'importPartial')) })
    expect(screen.queryByText(translatePrism('en', 'importSuccess'))).toBeNull()
  })

  it('exports the selected profile name and position instead of its host-local ID', async () => {
    const props = settingsProps()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, activeProfileId: 'second-id', profiles: [
      { id: 'first-id', name: 'Work', baseUrl: 'https://one.example/v1', model: 'one', hasApiKey: true, maskedApiKey: '***' },
      { id: 'second-id', name: 'Work', baseUrl: 'https://two.example/v1', model: 'two', hasApiKey: false, maskedApiKey: '' },
    ] }))))
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Config & About' }))
    await waitFor(() => { expect(fetch).toHaveBeenCalled() })
    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'exportConfigBtn') }))
    await waitFor(() => { expect(props.exportConfig).toHaveBeenCalledWith({
      stylePreset: 'technical',
      customPrompt: '',
      profiles: [
        { name: 'Work', baseUrl: 'https://one.example/v1', model: 'one' },
        { name: 'Work', baseUrl: 'https://two.example/v1', model: 'two' },
      ],
      activeProfile: 'Work', activeProfileIndex: 1,
    }) })
  })

  it('announces restored cloud metadata that still needs keys and sends one batch', async () => {
    const thought = { profiles: [{ name: 'Cloud', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' }], activeProfile: 'Cloud', activeProfileIndex: 0 }
    const props = { ...settingsProps(), importConfig: vi.fn(async () => ({ ok: true as const, settings: {}, thought })) }
    const requests: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, options?: RequestInit) => {
      const request = JSON.parse(typeof options?.body === 'string' ? options.body : '{}') as Record<string, unknown>
      if (request.action === 'import-config') requests.push(request)
      return new Response(JSON.stringify({ ok: true, importedProfilesNeedingKeys: 1 }))
    }))
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Config & About' }))
    fireEvent.click(screen.getByText('Apply Import'))
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(translatePrism('en', 'importNeedsKeys')) })
    expect(requests).toEqual([{ action: 'import-config', params: { ...thought, expectedRevision: '', mutationId: mutationIdMatcher } }])
  })

  it.each([false, 'reject'] as const)('retains the saved key indicator when clearing the host key fails (%s)', async (failure) => {
    const props = settingsProps()
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, options?: RequestInit) => {
      const request = JSON.parse(typeof options?.body === 'string' ? options.body : '{}') as { action?: string }
      if (request.action === 'save-config') {
        if (failure === 'reject') throw new Error('offline')
        return new Response(JSON.stringify({ ok: false }))
      }
      return new Response(JSON.stringify({ ok: true, activeProfileId: 'cloud', profiles: [
        { id: 'cloud', name: 'Cloud', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', hasApiKey: true, maskedApiKey: '***saved' },
      ] }))
    }))
    render(<PrismSettingsSection {...props} />)
    fireEvent.click(screen.getByRole('tab', { name: translatePrism('en', 'tabThought') }))
    const clear = await screen.findByRole('button', { name: translatePrism('en', 'thoughtClearKeyBtn') })
    fireEvent.click(clear)
    await screen.findByText(translatePrism('en', 'operationError'))
    expect(screen.getByRole('button', { name: translatePrism('en', 'thoughtClearKeyBtn') })).toBe(clear)
    expect(screen.getByPlaceholderText(`${translatePrism('en', 'thoughtApiKey')} (***saved)`)).toBeTruthy()
  })
})
