// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { translatePrism, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'

const lanes: ReturnType<typeof createPrismSettingsMutationLane>[] = []

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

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

function mountSettings(options: { locale?: PrismLocaleCode; thoughtTranslate?: 'ai' | 'machine' | 'off' } = {}) {
  const locale = options.locale ?? 'en'
  const lane = createPrismSettingsMutationLane()
  lanes.push(lane)
  const instance = createReadyPrismTestStore()
  instance.actions.syncEnvironment(locale, 'dark')
  instance.actions.syncSettings({
    ...instance.store.getSnapshot().settings,
    thoughtTranslate: options.thoughtTranslate ?? 'ai',
  }, 'memory', 0)
  const requests: Array<{
    route: string
    action: string
    params: Record<string, unknown>
    response: ReturnType<typeof deferred<Response>>
  }> = []
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const route = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { action: string; params?: Record<string, unknown> }
    const response = deferred<Response>()
    requests.push({ route, action: body.action, params: body.params ?? {}, response })
    if (body.action === 'get-config') return new Response(JSON.stringify(savedThought))
    return response.promise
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
    importConfig: vi.fn(async () => ({ ok: true as const, settings: {} })),
    resetDefaults: vi.fn(async () => {}),
    loadLocalFonts: vi.fn(async () => []),
  }
  const view = render(<PrismSettingsSection {...props} />)
  return {
    ...view,
    requests,
    mutations: () => requests.filter(request => request.action !== 'get-config'),
  }
}

function thoughtTab(locale: PrismLocaleCode = 'en'): void {
  fireEvent.click(screen.getByRole('tab', { name: translatePrism(locale, 'tabThought') }))
}

function baseUrlInput(locale: PrismLocaleCode = 'en'): HTMLInputElement {
  return screen.getByPlaceholderText<HTMLInputElement>(translatePrism(locale, 'thoughtApiBaseUrl'))
}

async function settle(
  request: { response: ReturnType<typeof deferred<Response>> },
  body: Record<string, unknown>,
): Promise<void> {
  await act(async () => { request.response.resolve(new Response(JSON.stringify(body))) })
}

afterEach(() => {
  cleanup()
  for (const lane of lanes.splice(0)) lane.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('Prism thought settings UI policy', () => {
  it('shows keyless badges for LAN hosts and key-required copy only when the host requires a key', async () => {
    mountSettings()
    thoughtTab()
    await waitFor(() => expect(baseUrlInput().value).toBe(localProfile.baseUrl))

    const badge = () => document.querySelector('[data-prism-thought-keyless]')
    const required = () => document.querySelector('[data-prism-thought-key-required]')
    expect(badge()?.textContent).toBe(translatePrism('en', 'thoughtKeylessBadge'))
    expect(required()).toBeNull()

    const url = baseUrlInput()
    for (const keylessUrl of [
      'http://192.168.1.50:11434/v1',
      'http://10.0.0.5:8000/v1',
      'http://172.16.4.8:1234/v1',
      'http://host.docker.internal:11434/v1',
      'http://lmstudio.lan:1234/v1',
      'http://ollama:11434/v1',
    ]) {
      fireEvent.change(url, { target: { value: keylessUrl } })
      expect(badge(), keylessUrl).not.toBeNull()
      expect(required(), keylessUrl).toBeNull()
    }

    for (const keyRequiredUrl of [
      'https://api.openai.com/v1',
      'http://169.254.169.254/v1',
      'http://127.0.0.1:22/v1',
      'http://[::invalid',
    ]) {
      fireEvent.change(url, { target: { value: keyRequiredUrl } })
      expect(badge(), keyRequiredUrl).toBeNull()
      expect(required()?.textContent, keyRequiredUrl).toBe(translatePrism('en', 'thoughtNewKeyRequired'))
    }

    fireEvent.change(url, { target: { value: 'http://192.168.1.50:11434/v1' } })
    const key = screen.getByLabelText<HTMLInputElement>(translatePrism('en', 'thoughtApiKey'))
    fireEvent.change(key, { target: { value: 'draft-key' } })
    expect(badge()).toBeNull()
    expect(required()).toBeNull()
    fireEvent.change(key, { target: { value: '' } })
    expect(badge()).not.toBeNull()
  })

  it('reports a missing thought body without changing provider diagnosis or other translation controls', async () => {
    document.body.innerHTML = `
      <main data-conversation-content data-content-phase="active">
        <div data-chat-flow-kind="assistant-step" data-chat-group-part="response">
          <div data-assistant-markdown>Answer without reasoning</div>
        </div>
        <div data-chat-flow-kind="turn-process" data-chat-turn="1">
          <button type="button" data-turn-process="1">Worked</button>
        </div>
      </main>
    `
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => expect(baseUrlInput().value).toBe(localProfile.baseUrl))

    const usageHint = () => document.querySelector('[data-prism-thought-no-body-hint]')
    await waitFor(() => expect(usageHint()?.textContent).toContain('expandable thought body'))
    expect(screen.getByRole<HTMLDivElement>('note').textContent).toContain('tool step summary')

    const toolSummariesOn = document.querySelector<HTMLButtonElement>('[data-prism-thought-tool-summaries-opt="true"]')!
    const titlesOn = document.querySelector<HTMLButtonElement>('[data-prism-thought-titles-opt="true"]')!
    expect(toolSummariesOn.disabled).toBe(false)
    expect(titlesOn.disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'thoughtDiagnoseBtn') }))
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(fixture.mutations()[0]!.action).toBe('diagnose')
    await settle(fixture.mutations()[0]!, { ok: true, ai: { ok: true, status: 200, catalog: 'listed' } })

    let grid = document.querySelector('[data-prism-thought-diagnose-grid]')!
    expect(grid.textContent).toContain(translatePrism('en', 'thoughtDiagListed'))
    expect(grid.textContent).not.toContain(translatePrism('en', 'operationError'))
    expect(grid.querySelector('[data-prism-thought-diagnose-no-body]')?.textContent).toContain('expandable thought body')
    expect(usageHint()).toBeNull()

    const conversation = document.querySelector('[data-conversation-content]')!
    const thought = document.createElement('div')
    thought.setAttribute('data-reasoning-content', '')
    thought.textContent = 'Visible reasoning'
    conversation.append(thought)
    await waitFor(() => expect(grid.querySelector('[data-prism-thought-diagnose-no-body]')).toBeNull())
    expect(grid.textContent).toContain(translatePrism('en', 'thoughtDiagListed'))

    thought.remove()
    await waitFor(() => expect(grid.querySelector('[data-prism-thought-diagnose-no-body]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'thoughtDiagnoseBtn') }))
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    await settle(fixture.mutations()[1]!, { ok: false, ai: { ok: false, status: 403 } })
    grid = document.querySelector('[data-prism-thought-diagnose-grid]')!
    expect(grid.textContent).toContain(translatePrism('en', 'thoughtDiagAuth'))
    expect(grid.querySelector('[data-prism-thought-diagnose-no-body]')?.textContent).toContain('expandable thought body')
  })

  it.each([
    ['zh-CN', '思考正文'],
    ['zh-TW', '思考正文'],
    ['en', 'expandable thought body'],
    ['ja', '思考本文'],
    ['ko', '사고 본문'],
    ['es', 'texto de pensamiento'],
    ['fr', 'texte de réflexion'],
    ['de', 'Denktext'],
    ['tr', 'düşünce metni'],
  ] as const)('renders the no-thought-body hint in %s', async (locale, phrase) => {
    document.body.innerHTML = `
      <main data-conversation-content data-content-phase="active">
        <div data-chat-group-part="response">
          <div data-assistant-markdown>Answer without reasoning</div>
        </div>
      </main>
    `
    const fixture = mountSettings({ locale })
    thoughtTab(locale)
    await waitFor(() => {
      expect(document.querySelector('[data-prism-thought-no-body-hint]')?.textContent).toContain(phrase)
    })
    fixture.unmount()
  })

  it('blocks unsafe draft endpoints and proxies before saving or testing', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => expect(baseUrlInput().value).toBe(localProfile.baseUrl))
    const url = baseUrlInput()
    const testButton = screen.getByRole<HTMLButtonElement>('button', { name: translatePrism('en', 'thoughtTestBtn') })

    for (const [endpoint, error] of [
      ['http://169.254.169.254/latest/meta-data', 'Blocked target host (SSRF protection)'],
      ['http://localhost:22/v1', 'Blocked target port: 22'],
      ['ftp://127.0.0.1/v1', 'Unsupported protocol: ftp:'],
      ['http://[::invalid', 'Invalid Base URL format'],
    ]) {
      fireEvent.change(url, { target: { value: endpoint } })
      fireEvent.click(testButton)
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(error))
      expect(fixture.mutations()).toHaveLength(0)
    }

    fireEvent.change(url, { target: { value: 'http://192.168.1.50:11434/v1' } })
    fireEvent.change(screen.getByLabelText(translatePrism('en', 'thoughtProxyModeTitle')), { target: { value: 'custom' } })
    const proxyInput = screen.getByPlaceholderText<HTMLInputElement>(translatePrism('en', 'thoughtProxyUrlTitle'))
    for (const [proxy, error] of [
      ['http://169.254.169.254:8080', 'Blocked SSRF proxy host'],
      ['http://127.0.0.1:22', 'Blocked proxy port: 22'],
      ['ftp://proxy.example.test:21', 'Unsupported proxy protocol: ftp:'],
      ['http://***@127.0.0.1:8080', 'Invalid proxy credentials'],
      ['http://[::invalid', 'Malformed proxy URL'],
    ]) {
      fireEvent.change(proxyInput, { target: { value: proxy } })
      fireEvent.click(testButton)
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(error))
      expect(fixture.mutations()).toHaveLength(0)
    }
  })

  it('saves before testing and sends the saved endpoint and proxy selection without the API key', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => expect(baseUrlInput().value).toBe(localProfile.baseUrl))
    const targetUrl = 'http://192.168.1.50:11434/v1'
    const proxyUrl = 'socks5://alice:secretPass@127.0.0.1:1080'
    const maskedProxyUrl = 'socks5://***@127.0.0.1:1080'
    fireEvent.change(baseUrlInput(), { target: { value: targetUrl } })
    fireEvent.change(screen.getByPlaceholderText(translatePrism('en', 'thoughtModelName')), { target: { value: 'qwen3' } })
    fireEvent.change(screen.getByLabelText(translatePrism('en', 'thoughtApiKey')), { target: { value: 'draft-api-key' } })
    fireEvent.change(screen.getByLabelText(translatePrism('en', 'thoughtProxyModeTitle')), { target: { value: 'custom' } })
    fireEvent.change(screen.getByPlaceholderText(translatePrism('en', 'thoughtProxyUrlTitle')), { target: { value: proxyUrl } })

    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'thoughtTestBtn') }))
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    const save = fixture.mutations()[0]!
    expect(save.action).toBe('save-config')
    expect(fixture.mutations().some(request => request.action === 'test-connection')).toBe(false)
    expect(save.params).toMatchObject({
      proxyMode: 'custom',
      proxyUrl,
      upsertProfile: {
        id: 'a',
        name: 'Local',
        baseUrl: targetUrl,
        model: 'qwen3',
        protocol: 'openai-compat',
        apiKey: 'draft-api-key',
      },
    })

    await settle(save, {
      ...savedThought,
      revision: 'rev-2',
      profiles: [{
        ...localProfile,
        baseUrl: targetUrl,
        model: 'qwen3',
        hasApiKey: true,
        maskedApiKey: '****',
      }],
      proxyMode: 'custom',
      proxyUrl: maskedProxyUrl,
    })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    const test = fixture.mutations()[1]!
    expect(test.action).toBe('test-connection')
    expect(test.params).toMatchObject({
      profileId: 'a',
      baseUrl: targetUrl,
      apiKey: '',
      model: 'qwen3',
      protocol: 'openai-compat',
      proxyMode: 'custom',
      customProxyUrl: maskedProxyUrl,
      targetLang: 'en',
    })
    expect(JSON.stringify(test.params)).not.toContain('draft-api-key')
    expect(JSON.stringify(test.params)).not.toContain('alice')

    await settle(test, { ok: true, translatedText: 'Connected' })
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Connected'))
  })

  it('does not test when saving fails and reports a failed connection test without claiming success', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => expect(baseUrlInput().value).toBe(localProfile.baseUrl))
    const testButton = screen.getByRole('button', { name: translatePrism('en', 'thoughtTestBtn') })

    fireEvent.click(testButton)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    expect(fixture.mutations()[0]!.action).toBe('save-config')
    await settle(fixture.mutations()[0]!, { ok: false, error: 'save refused' })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('save refused'))
    expect(fixture.mutations().map(request => request.action)).toEqual(['save-config'])

    fireEvent.click(testButton)
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    const save = fixture.mutations()[1]!
    await settle(save, { ...savedThought, revision: 'rev-3' })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(3))
    const test = fixture.mutations()[2]!
    expect(test.action).toBe('test-connection')
    await settle(test, { ok: false, error: 'Host refused connection' })
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Host refused connection'))
    expect(document.body.textContent).not.toContain('Connected')
  })

  it('uses the saved endpoint and host proxy policy when a save response omits proxy fields', async () => {
    const fixture = mountSettings()
    thoughtTab()
    await waitFor(() => expect(baseUrlInput().value).toBe(localProfile.baseUrl))
    const targetUrl = 'http://192.168.1.50:11434/v1'
    const draftProxy = 'socks5://alice:{{PASSWORD_lxh5hf}}@127.0.0.1:1080'
    fireEvent.change(baseUrlInput(), { target: { value: targetUrl } })
    fireEvent.change(screen.getByPlaceholderText(translatePrism('en', 'thoughtModelName')), { target: { value: 'qwen3' } })
    fireEvent.change(screen.getByLabelText(translatePrism('en', 'thoughtProxyModeTitle')), { target: { value: 'custom' } })
    fireEvent.change(screen.getByPlaceholderText(translatePrism('en', 'thoughtProxyUrlTitle')), { target: { value: draftProxy } })

    fireEvent.click(screen.getByRole('button', { name: translatePrism('en', 'thoughtTestBtn') }))
    await waitFor(() => expect(fixture.mutations()).toHaveLength(1))
    await settle(fixture.mutations()[0]!, {
      ...savedThought,
      revision: 'rev-4',
      profiles: [{ ...localProfile, baseUrl: targetUrl, model: 'qwen3' }],
    })
    await waitFor(() => expect(fixture.mutations()).toHaveLength(2))
    const test = fixture.mutations()[1]!
    expect(test.action).toBe('test-connection')
    expect(test.params).toMatchObject({
      profileId: 'a',
      baseUrl: targetUrl,
      apiKey: '',
      model: 'qwen3',
    })
    expect(test.params).not.toHaveProperty('proxyMode')
    expect(test.params).not.toHaveProperty('customProxyUrl')
    expect(JSON.stringify(test.params)).not.toContain('alice')
  })
})
