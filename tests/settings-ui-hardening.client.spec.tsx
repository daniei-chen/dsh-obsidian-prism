// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { createFontPreview, CUSTOM_FONTS_STYLE_ID, type FontField } from '../src/theme/client/runtime/font-customizer.ts'
import { NativeTypographySettings } from '../src/theme/client/ui/NativeTypographySettings.tsx'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import { DEFAULT_PRISM_SETTINGS, type ConfigImportResult, type PrismSettings } from '../src/theme/shared/schema.ts'

const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []
const previews: ReturnType<typeof createFontPreview>[] = []

const localProfile = {
  id: 'a',
  name: 'Local',
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'model-a',
  hasApiKey: false,
  maskedApiKey: '',
}

const savedThought = {
  ok: true,
  revision: 'rev-1',
  profiles: [localProfile],
  activeProfileId: 'a',
  translateTitles: false,
  translateToolSummaries: false,
}

const customFonts = {
  chatFont: 'custom' as const,
  chatFontCustom: 'Maple Mono',
  codeFont: 'custom' as const,
  codeFontCustom: 'Fira Code',
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

interface RpcBody {
  action?: string
  params?: Record<string, unknown>
}

type RpcHandler = (request: { path: string; method: string; body: RpcBody | undefined }) =>
  Response | Promise<Response> | undefined

function mountSettings(options: {
  locale?: PrismLocaleCode
  settings?: Partial<PrismSettings>
  writable?: boolean
  importConfig?: (text: string) => Promise<ConfigImportResult>
  loadLocalFonts?: () => Promise<{ status: 'success'; families: string[] } | string[]>
  previewFont?: (field: FontField, value: string) => () => void
  handle?: RpcHandler
} = {}) {
  const locale = options.locale ?? 'en'
  const lane = createPrismSettingsMutationLane()
  lanes.push(lane)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment(locale, 'dark')
  instance.actions.syncSettings({ ...DEFAULT_PRISM_SETTINGS, ...options.settings }, 'host', 1)
  instance.actions.syncSettingsStatus('ready', options.writable ?? true, true)
  const importConfig = vi.fn(options.importConfig ?? (async () => ({ ok: true as const, settings: {} })))
  const loadLocalFonts = vi.fn(options.loadLocalFonts ?? (async () => []))
  const previewFont = vi.fn(options.previewFont ?? (() => () => {}))
  const validCss = {
    ok: true, css: '', revision: 'rev-1', status: 'empty',
    blockedImports: 0, blockedRemoteUrls: 0, blockedDangerousExprs: 0,
  }
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    let body: RpcBody | undefined
    if (typeof init?.body === 'string') {
      try { body = JSON.parse(init.body) as RpcBody } catch { body = undefined }
    }
    if (method === 'GET' && path.includes('/prism-api/custom-css')) {
      return new Response(JSON.stringify(validCss))
    }
    if (body?.action === 'get-config') {
      if (path.includes('/prism-api/thought/rpc')) return new Response(JSON.stringify(savedThought))
      if (path.includes('/prism-api/suggester/rpc')) {
        return new Response(JSON.stringify({ ok: true, profiles: [], enabled: false, ttlMinutes: 15 }))
      }
      if (path.includes('/prism-api/wallpaper/rpc')) {
        return new Response(JSON.stringify({
          ok: true, enabled: false, mediaPath: '', opacity: 0.28, blurPx: 4,
          dimOverlay: 0.35, convOverlay: null, fit: 'cover', pauseOnBlur: true,
        }))
      }
    }
    if (path.includes('/prism-api/config-snapshots/rpc') && body?.action === 'list') {
      return new Response(JSON.stringify({ ok: true, snapshots: [] }))
    }
    const handled = await options.handle?.({ path, method, body })
    if (handled !== undefined) return handled
    return new Response(JSON.stringify({ ok: true, profiles: [], snapshots: [] }))
  })
  vi.stubGlobal('fetch', fetchMock)
  const props = {
    nativeHost: true,
    runSettingsOperation: lane.run,
    ...lane.revisions,
    useStore: (<T,>(select: (state: ReturnType<typeof instance.store.getSnapshot>) => T) => select(instance.store.getSnapshot())) as never,
    useSessions: (() => undefined) as never,
    useWorkspaces: (() => undefined) as never,
    actions: instance.actions as never,
    close: vi.fn(),
    setField: vi.fn(),
    applyPreset: vi.fn(),
    exportConfig: vi.fn(() => '{}'),
    importConfig,
    resetDefaults: vi.fn(async () => {}),
    loadLocalFonts,
    previewFont,
  }
  const view = render(<PrismSettingsSection {...props} />)
  return { ...view, instance, importConfig, loadLocalFonts, previewFont, fetchMock }
}

function openTab(key: PrismI18nKey, locale: PrismLocaleCode = 'en'): void {
  fireEvent.click(screen.getByRole('tab', { name: translatePrism(locale, key) }))
}

async function openWorkspace(): Promise<void> {
  openTab('tabWorkspace')
  await waitFor(() => {
    expect(document.querySelector<HTMLTextAreaElement>('[data-prism-custom-css-source]')?.disabled).toBe(false)
  })
}

async function openThought(): Promise<void> {
  openTab('tabThought')
  await waitFor(() => {
    expect(screen.getByPlaceholderText<HTMLInputElement>(
      translatePrism('en', 'thoughtApiBaseUrl'),
    ).value).toBe(localProfile.baseUrl)
  })
}

function attachPreview(instance: ReturnType<typeof createReadyPrismTestStore>) {
  const preview = createFontPreview(document, () => instance.store.getSnapshot().settings)
  previews.push(preview)
  preview.sync()
  const previewCalls: Array<[FontField, string]> = []
  const releaseCalls: Array<[FontField, string]> = []
  const previewFont = (field: FontField, value: string): (() => void) => {
    previewCalls.push([field, value])
    const release = preview.preview(field, value)
    return () => {
      releaseCalls.push([field, value])
      release()
    }
  }
  return { preview, previewFont, previewCalls, releaseCalls }
}

function customInput(role: 'chat' | 'code'): HTMLInputElement {
  return document.querySelector<HTMLInputElement>(`input[data-prism-setting="${role}FontCustom"]`)!
}

function customStyle(): string {
  return document.getElementById(CUSTOM_FONTS_STYLE_ID)?.textContent ?? ''
}

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  for (const preview of previews.splice(0)) preview.destroy()
  for (const lane of lanes.splice(0)) lane.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('settings markup and font controls', () => {
  it('marks the wallpaper card used by the no-:has() gesture selectors', () => {
    const mounted = mountSettings()
    openTab('tabBeta')
    const card = mounted.container.querySelector('[data-prism-wallpaper-card]')
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain(translatePrism('en', 'wallpaperSectionTitle'))
  })

  it('applies autocomplete, spelling and length safeguards to custom font inputs', async () => {
    const mounted = mountSettings({ settings: customFonts })
    await openWorkspace()
    for (const role of ['chat', 'code'] as const) {
      const input = customInput(role)
      expect(input.maxLength).toBe(160)
      expect(input.getAttribute('autocomplete')).toBe('off')
      expect(input.getAttribute('spellcheck')).toBe('false')
    }

    const native = render(<NativeTypographySettings
      locale="en"
      appearance={{ fontFamilies: { text: 'Maple Mono', terminal: 'Fira Code' } }}
      actions={{ setFamily: vi.fn(), setSize: vi.fn() }}
    />)
    for (const role of ['text', 'terminal'] as const) {
      const input = native.container.querySelector<HTMLInputElement>(`input[data-prism-native-font-custom="${role}"]`)!
      expect(input.maxLength).toBe(160)
      expect(input.getAttribute('autocomplete')).toBe('off')
      expect(input.getAttribute('spellcheck')).toBe('false')
    }
  })
})

describe('custom font reset behavior', () => {
  it('previews the default immediately, sends a sparse patch and ignores a duplicate pending reset', async () => {
    const pending = deferred<ConfigImportResult>()
    let attached!: ReturnType<typeof attachPreview>
    const mounted = mountSettings({
      settings: customFonts,
      importConfig: () => pending.promise,
      previewFont: (field, value) => attached.previewFont(field, value),
    })
    const preview = attached = attachPreview(mounted.instance)
    await openWorkspace()
    const input = customInput('chat')
    expect(input.value).toBe('Maple Mono')
    expect(customStyle()).toContain('Maple Mono')

    const reset = mounted.container.querySelector<HTMLButtonElement>('[data-prism-clear-chat-font]')!
    fireEvent.click(reset)
    expect(preview.previewCalls).toEqual([['chatFontCustom', '']])
    expect(input.value).toBe('')
    expect(customStyle()).not.toContain('Maple Mono')
    expect(customStyle()).toContain('Fira Code')
    expect(mounted.importConfig).toHaveBeenCalledTimes(1)
    expect(JSON.parse(mounted.importConfig.mock.calls[0]![0])).toEqual({
      settings: { chatFont: 'default', chatFontCustom: '' },
    })

    fireEvent.click(reset)
    expect(mounted.importConfig).toHaveBeenCalledTimes(1)
    expect(preview.previewCalls).toEqual([['chatFontCustom', '']])
    expect(preview.releaseCalls).toEqual([])

    act(() => {
      mounted.instance.actions.syncSettings({
        ...mounted.instance.store.getSnapshot().settings,
        chatFont: 'default',
        chatFontCustom: '',
      }, 'host', 2)
      preview.preview.sync()
    })
    await act(async () => {
      pending.resolve({ ok: true, settings: { chatFont: 'default', chatFontCustom: '' } })
      await pending.promise
    })
    await waitFor(() => expect(preview.releaseCalls).toEqual([['chatFontCustom', '']]))
    expect(customStyle()).not.toContain('Maple Mono')
  })

  it('restores the saved font preview and editable draft when reset persistence fails', async () => {
    const pending = deferred<ConfigImportResult>()
    let attached!: ReturnType<typeof attachPreview>
    const mounted = mountSettings({
      settings: customFonts,
      importConfig: () => pending.promise,
      previewFont: (field, value) => attached.previewFont(field, value),
    })
    const preview = attached = attachPreview(mounted.instance)
    await openWorkspace()
    const input = customInput('chat')

    fireEvent.click(mounted.container.querySelector<HTMLButtonElement>('[data-prism-clear-chat-font]')!)
    expect(input.value).toBe('')
    expect(customStyle()).not.toContain('Maple Mono')
    await act(async () => {
      pending.resolve({ ok: false, error: 'write failed' })
      await Promise.resolve()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(input.value).toBe('Maple Mono')
      expect(customStyle()).toContain('Maple Mono')
      expect(preview.releaseCalls).toEqual([['chatFontCustom', '']])
    })
  })

  it('invalidates an in-flight local-font query when the custom font is reset', async () => {
    const fonts = deferred<string[]>()
    const mounted = mountSettings({
      settings: customFonts,
      importConfig: async () => ({ ok: true, settings: {} }),
      loadLocalFonts: () => fonts.promise,
    })
    await openWorkspace()
    fireEvent.click(mounted.container.querySelector<HTMLButtonElement>('[data-prism-chat-load-fonts]')!)
    expect(document.querySelector('[data-prism-font-query-status="chat"]')).not.toBeNull()
    fireEvent.click(mounted.container.querySelector<HTMLButtonElement>('[data-prism-clear-chat-font]')!)
    expect(document.querySelector('[data-prism-font-query-status="chat"]')).toBeNull()

    await act(async () => {
      fonts.resolve(['Inter'])
      await fonts.promise
    })
    expect(document.querySelector('[data-prism-font-query-status="chat"]')).toBeNull()
    expect(mounted.container.querySelector('select[data-prism-setting="chatFontCustom"]')).toBeNull()
  })

  it('does not reset a font or start a preview while settings are read-only', async () => {
    const release = vi.fn()
    const previewFont = vi.fn(() => release)
    const mounted = mountSettings({ settings: customFonts, writable: false, previewFont })
    await openWorkspace()
    const input = customInput('chat')
    fireEvent.click(mounted.container.querySelector<HTMLButtonElement>('[data-prism-clear-chat-font]')!)
    expect(mounted.importConfig).not.toHaveBeenCalled()
    expect(previewFont).not.toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()
    expect(input.value).toBe('Maple Mono')
  })
})

describe('redacted settings error presentation', () => {
  const sensitive = 'Bearer abcdefghijklmnop token=topsecret C:\\Users\\alice\\server.mjs:9:1'

  it('sanitizes a thought save error shown through reportFailure', async () => {
    mountSettings({
      settings: { thoughtTranslate: 'ai' },
      handle: ({ path, body }) => {
        if (path.includes('/prism-api/thought/rpc') && body?.action === 'save-config') {
          return new Response(JSON.stringify({ ok: false, error: `Save rejected ${sensitive}` }))
        }
      },
    })
    await openThought()
    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'thoughtTestBtn') }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Save rejected')
    expect(alert.textContent).not.toMatch(/abcdefghijklmnop|topsecret|C:\\Users|server\.mjs/)
  })

  it('sanitizes a rejected thought model-fetch error caught from transport', async () => {
    mountSettings({
      settings: { thoughtTranslate: 'ai' },
      handle: ({ path, body }) => {
        if (path.includes('/prism-api/thought/rpc') && body?.action === 'fetch-models') {
          return new Response(JSON.stringify({ error: `Fetch rejected ${sensitive}` }), { status: 502 })
        }
      },
    })
    await openThought()
    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'thoughtFetchModelsBtn') }))
    await waitFor(() => expect(document.body.textContent).toContain('Fetch rejected'))
    expect(document.body.textContent).not.toMatch(/abcdefghijklmnop|topsecret|C:\\Users|server\.mjs/)
  })

  it('sanitizes a configuration snapshot failure before rendering the status line', async () => {
    const mounted = mountSettings({
      handle: ({ path, body }) => {
        if (path.includes('/prism-api/config-snapshots/rpc') && body?.action === 'create') {
          return new Response(JSON.stringify({ error: `Snapshot rejected ${sensitive}` }), { status: 500 })
        }
      },
    })
    openTab('tabConfig')
    fireEvent.click(await waitFor(() => {
      const button = mounted.container.querySelector<HTMLButtonElement>('[data-prism-snapshot-create]')
      expect(button).not.toBeNull()
      return button!
    }))
    await waitFor(() => {
      const status = mounted.container.querySelector('[data-prism-snapshot-status]')
      expect(status?.textContent).toContain('Snapshot rejected')
      expect(status?.textContent).not.toMatch(/abcdefghijklmnop|topsecret|C:\\Users|server\.mjs/)
    })
  })
})
